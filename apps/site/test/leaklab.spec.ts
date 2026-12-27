import { expect, test, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview, type PreviewServer } from 'vite';
import red from '../src/data/red.json' with { type: 'json' };
import runs from '../src/data/runs.json' with { type: 'json' };

// The production build, with its CSP, served as Pages serves it.
const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url));
let outDir: string;
let server: PreviewServer;
let url: string;

test.beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'leaklab-'));
  await build({ configFile, logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
    preview: { port: 0 },
  });
  url = server.resolvedUrls!.local[0]!;
});

test.afterAll(async () => {
  await server.close();
  await rm(outDir, { recursive: true, force: true });
});

let problems: string[];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(url);
});

test.afterEach(() => {
  // A CSP violation reports itself to the console.
  expect(problems).toEqual([]);
});

const banner = (page: Page) => page.getByTestId('verdict');
const inspector = (page: Page) => page.getByRole('region', { name: 'Inspector' });
const cell = (page: Page, type: string, host: string) =>
  page.getByRole('button', { name: new RegExp(`^${type} to ${host.replaceAll('.', '\\.')}`) });
const cells = (page: Page) => page.getByTestId('matrix').getByRole('button');

test('banner shows FAIL with icon and word for the red run and PASS for green', async ({
  page,
}) => {
  await expect(banner(page)).toContainText('FAIL');
  await expect(banner(page).locator('svg[data-icon="fail"]')).toBeVisible();
  await expect(page.getByText(`${red.findings.length} findings`)).toBeVisible();
  await expect(page.getByRole('link', { name: `CI run #${runs.red.number}` })).toHaveAttribute(
    'href',
    red.ci_run_url,
  );
  await expect(page.getByText('server-side forwarding is out of reach')).toBeVisible();

  await page.getByRole('button', { name: 'Green run' }).click();
  await expect(banner(page)).toContainText('PASS');
  await expect(banner(page).locator('svg[data-icon="pass"]')).toBeVisible();
});

test('toggle flips the banner', async ({ page }) => {
  const redButton = page.getByRole('button', { name: 'Red run' });
  const greenButton = page.getByRole('button', { name: 'Green run' });
  await expect(redButton).toHaveAttribute('aria-pressed', 'true');

  await greenButton.click();
  await expect(banner(page)).toContainText('PASS');
  await expect(greenButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: `CI run #${runs.green.number}` })).toBeVisible();

  await redButton.click();
  await expect(banner(page)).toContainText('FAIL');
});

test('clicking the ad-pixel email cell opens the inspector with the chain steps', async ({
  page,
}) => {
  await cell(page, 'email', 'pixel.adco.localhost').click();
  const steps = inspector(page).getByRole('list', { name: 'Decoding chain' }).getByRole('listitem');
  const email = red.canaries.find((c) => c.type === 'email')!.value;
  const digest = 'd8d4c97c9a06b0748c46f0f1ce8de2502417e9eb547bc80a0021b38ea712baf2';
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toContainText(email);
  await expect(steps.nth(1)).toContainText('trim+lowercase');
  await expect(steps.nth(1)).toContainText(email.toLowerCase());
  await expect(steps.nth(2)).toContainText('SHA-256');
  await expect(steps.nth(2)).toContainText(digest);
  await expect(steps.nth(3)).toContainText('JSON');
  await expect(steps.nth(4)).toContainText('Sent');
  await expect(inspector(page)).toContainText('pixel.adco.localhost');
  await expect(inspector(page)).toContainText('application/json');
  await expect(inspector(page).locator('mark').first()).toHaveText(digest);
});

test('a prompt finding shows its message index and role', async ({ page }) => {
  await cell(page, 'SIN', 'chat.helpbot.localhost').click();
  await expect(inspector(page)).toContainText('message 0');
  await expect(inspector(page)).toContainText('role user');
});

test('a clean cell says what was scanned', async ({ page }) => {
  await page.getByRole('button', { name: 'Green run' }).click();
  await cell(page, 'email', 'pixel.adco.localhost').click();
  await expect(inspector(page)).toContainText('No planted email was found');
  await expect(inspector(page)).toContainText('1 request');
});

test('every cell is reachable and operable by keyboard', async ({ page }) => {
  const all = await cells(page).all();
  expect(all).toHaveLength(25);
  await all[0]!.focus();
  for (const [index, button] of all.entries()) {
    if (index > 0) await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press(index % 2 ? 'Space' : 'Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(inspector(page).getByRole('heading').first()).toBeVisible();
});

test('no cell relies on colour alone', async ({ page }) => {
  for (const name of ['Red run', 'Green run']) {
    await page.getByRole('button', { name }).click();
    for (const button of await cells(page).all()) {
      await expect(button.locator('svg[data-icon]')).toBeVisible();
      await expect(button).toHaveText(/^(clean|sha256|prompt|body)$/);
    }
  }
});

test('the CSP meta of design 7.3 is the first element of head', async ({ page }) => {
  const first = await page.evaluate(() => {
    const element = document.head.firstElementChild!;
    return [element.getAttribute('http-equiv'), element.getAttribute('content')];
  });
  expect(first).toEqual([
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; worker-src 'self'; form-action 'none'; base-uri 'none'",
  ]);
});

test('the selected cell is marked by more than its background', async ({ page }) => {
  const selected = cell(page, 'email', 'pixel.adco.localhost');
  await expect(selected).toHaveCSS('box-shadow', 'none');
  await selected.click();
  await expect(selected).toHaveCSS('box-shadow', /inset/);
});

test('selecting a cell announces it and its finding count, not the inspector', async ({ page }) => {
  const status = page.getByTestId('selection-status');
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toHaveText('');
  await cell(page, 'email', 'pixel.adco.localhost').click();
  const count = await inspector(page).getByRole('article').count();
  await expect(status).toHaveText(
    `email to pixel.adco.localhost: ${count} ${count === 1 ? 'finding' : 'findings'}`,
  );
  await expect(inspector(page)).not.toHaveAttribute('aria-live');
});

test('the policy is shown read-only', async ({ page }) => {
  const policy = page.getByRole('region', { name: 'Policy' });
  await policy.getByText('privacy.policy.yml').click();
  await expect(policy).toContainText('default: deny');
});
