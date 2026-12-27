// AC9: the built page talks to its own origin only and keeps nothing, with and without its CSP.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import red from '../src/data/red.json' with { type: 'json' };
import { serveSite } from './serve';

type Site = Awaited<ReturnType<typeof serveSite>>;
let normal: Site;
let noCsp: Site;
test.beforeAll(async () => {
  [normal, noCsp] = [await serveSite(), await serveSite('nocsp')];
});
test.afterAll(async () => {
  await normal?.close();
  await noCsp?.close();
});

const DESIGN = 'docs/superpowers/specs/2026-12-12-canary-leak-gate-design.md';
const designPolicy = () =>
  /CSP in a `<meta>` as the first element of `<head>`: `([^`]+)`/.exec(
    readFileSync(DESIGN, 'utf8'),
  )![1]!;

const email = red.canaries.find((c) => c.type === 'email')!.value;
const pasted = `POST /c?em=${encodeURIComponent(email)} HTTP/1.1\nHost: pixel.adco.localhost\n\n${email}`;

/** Everything a visitor can do on the two screens, short of following a link away. */
async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Green run' }).click();
  await page.getByRole('button', { name: 'Red run' }).click();
  for (const cell of await page.getByTestId('matrix').getByRole('button').all()) await cell.click();
  await page.getByRole('region', { name: 'Policy' }).getByText('privacy.policy.yml').click();
  const box = page.getByRole('textbox', { name: 'Request to scan' });
  const results = page.getByTestId('paste-results');
  await box.fill(`http://pixel.adco.localhost/?e=${email}`);
  await page.getByRole('button', { name: 'Scan' }).click();
  await expect(results).toContainText('FAIL');
  await box.fill(pasted);
  await page.getByRole('button', { name: 'Scan' }).click();
  await expect(results.getByRole('article').first()).toBeVisible();
  await page.getByRole('link', { name: 'Proof' }).click();
  await page.locator('#proof-catalogue summary').click();
  await expect(page.getByTestId('entries')).toBeVisible();
  await page.getByRole('link', { name: 'Leak Lab' }).click();
  await expect(page.getByTestId('matrix')).toBeVisible();
  // A send put off until after the last action would still be counted.
  await page.waitForTimeout(500);
}

/** Records every request, socket, new window and navigation that the context makes. */
function watch(context: BrowserContext, page: Page) {
  const seen = { requests: [] as string[], navigations: [] as string[], windows: 0 };
  context.on('request', (request) => seen.requests.push(request.url()));
  context.on('page', () => seen.windows++);
  page.on('websocket', (socket) => seen.requests.push(socket.url()));
  page.on('framenavigated', (frame) => seen.navigations.push(frame.url()));
  return seen;
}

const foreign = (urls: string[], site: string) =>
  urls.filter((u) => new URL(u).origin !== new URL(site).origin);

const ELSEWHERE = 'http://elsewhere.localhost:9/';

for (const build of ['normal', 'no-CSP'] as const) {
  test(`every request goes to the site's own origin (${build} build)`, async ({
    context,
    page,
  }) => {
    const site = build === 'normal' ? normal.url : noCsp.url;
    const seen = watch(context, page);
    await visit(page, site);
    await expect(page.locator('meta[http-equiv]')).toHaveCount(build === 'normal' ? 1 : 0);
    // The document, its script and its style sheet at least: the listener was listening.
    expect(seen.requests.length).toBeGreaterThanOrEqual(3);
    expect(foreign(seen.requests, site)).toEqual([]);
    expect(foreign(seen.navigations, site)).toEqual([]);
    expect(seen.windows).toBe(0);
    if (build === 'no-CSP') {
      // With no policy in the way, a send off the origin would have shown up here.
      await page.evaluate((to) => fetch(to).catch(() => undefined), ELSEWHERE);
      expect(foreign(seen.requests, site)).toEqual([ELSEWHERE]);
    }
  });
}

test('securitypolicyviolation count is 0 in the normal build', async ({ context, page }) => {
  const violations: string[] = [];
  await context.exposeFunction('reportViolation', (what: string) => violations.push(what));
  await context.addInitScript(() => {
    addEventListener('securitypolicyviolation', (event) => {
      void (window as unknown as { reportViolation(what: string): void }).reportViolation(
        `${event.violatedDirective} ${event.blockedURI}`,
      );
    });
  });
  await visit(page, normal.url);
  expect(violations).toEqual([]);
  // The counter does count: the policy forbids every connection.
  await page.evaluate((to) => fetch(to).catch(() => undefined), ELSEWHERE);
  await expect.poll(() => violations).toEqual([`connect-src ${ELSEWHERE}`]);
});

test('meta policy string equals the design doc string and is the first head element', async ({
  page,
}) => {
  await page.goto(normal.url);
  const first = await page.evaluate(() => {
    const element = document.head.firstElementChild!;
    return [element.getAttribute('http-equiv'), element.getAttribute('content')];
  });
  expect(first).toEqual(['Content-Security-Policy', designPolicy()]);
});

test('paste box and page persist nothing', async ({ context, page }) => {
  await visit(page, normal.url);
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    cookie: document.cookie,
  }));
  expect(stored).toEqual({
    local: 0,
    session: 0,
    databases: 0,
    caches: 0,
    workers: 0,
    cookie: '',
  });
  expect(await context.cookies()).toEqual([]);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Request to scan' })).toHaveValue('');
});
