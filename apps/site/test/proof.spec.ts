import { evaluate, loadPolicy, scan, type RequestRecord } from '@canary-leak-gate/core';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import holdout from '../src/data/holdout-result.json' with { type: 'json' };
import red from '../src/data/red.json' with { type: 'json' };
import runs from '../src/data/runs.json' with { type: 'json' };
import { serveSite } from './serve';

let site: Awaited<ReturnType<typeof serveSite>>;
test.beforeAll(async () => {
  site = await serveSite();
});
test.afterAll(async () => {
  await site.close();
});

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(site.url);
});
test.afterEach(() => {
  expect(problems).toEqual([]);
});

const openProof = async (page: Page) => {
  await page.getByRole('link', { name: 'Proof' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('seeded leaks');
};
const pageFits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('the two screens are one click apart and say which is current', async ({ page }) => {
  const proof = page.getByRole('link', { name: 'Proof' });
  const lab = page.getByRole('link', { name: 'Leak Lab' });
  await expect(lab).toHaveAttribute('aria-current', 'page');
  await proof.focus();
  await page.keyboard.press('Enter');
  await expect(proof).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('seeded leaks');
  await lab.click();
  await expect(page.getByTestId('matrix')).toBeVisible();
});

test('opening Proof keeps the nav and the focused link on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  const link = page.getByRole('link', { name: 'Proof' });
  await link.focus();
  for (const press of ['first', 'again']) {
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('seeded leaks');
    await expect(link, press).toBeFocused();
    await expect(link, press).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY), press).toBe(0);
  }
});

test('recall is shown by category with counts, inside and outside the matrix', async ({ page }) => {
  await openProof(page);
  const recall = page.locator('#proof-recall');
  await expect(recall.getByRole('row', { name: /inside the matrix.*29 of 29/i })).toBeVisible();
  await expect(recall.getByRole('row', { name: /outside the matrix.*0 of 6/i })).toBeVisible();
  await expect(recall.getByRole('row', { name: /^hashed/ }).first()).toContainText(/\d+ of \d+/);
  // Every missed leak is named.
  await expect(recall.getByText('oom-adpixel-salted-email-hash')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('100%');
});

test('the hold-out figure comes with its sample size and its weakness', async ({ page }) => {
  await openProof(page);
  const section = page.locator('#proof-holdout');
  const leaks = `${holdout.recall.hit} of ${holdout.recall.total}`;
  await expect(section.getByTestId('holdout-recall')).toContainText(leaks);
  await expect(section).toContainText(`${holdout.entries.length} entries`);
  await expect(section).toContainText(`No violation on any of ${holdout.controls.total} controls`);
  await expect(section).toContainText('weak evidence');
  await expect(section).toContainText(`3 of the ${holdout.controls.total}`);
  await expect(section).toContainText('None of the 5 is a near-miss of a planted value');
  await expect(section).toContainText('only by chance');
  await expect(section.getByRole('link', { name: /hold-out run/i })).toHaveAttribute(
    'href',
    holdout.ci_run_url,
  );
});

test('controls, noise test and blind spots are reported with their sizes', async ({ page }) => {
  await openProof(page);
  await expect(page.locator('#proof-controls')).toContainText('0 of 16 controls');
  await expect(page.locator('#proof-controls')).toContainText('10,000');
  await expect(page.locator('#proof-controls')).toContainText('9 of the 16');
  await expect(page.locator('#proof-controls')).toContainText('control-analytics-postal-fsa-only');
  const blind = page.locator('#proof-blind-spots');
  await expect(blind.locator('tbody tr')).toHaveCount(12);
  await expect(blind).toContainText('caught although declared');
  await expect(blind).toContainText('not exercised');
  await expect(blind).toContainText('missed as declared');
});

test('the catalogue shows its commit order, changelog and every entry', async ({ page }) => {
  await openProof(page);
  const section = page.locator('#proof-catalogue');
  await expect(section.getByRole('link', { name: /compare/i })).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/.+\/compare\/[0-9a-f]{40}\.\.\.[0-9a-f]{40}$/,
  );
  await expect(section).toContainText('blind-unload-beacon-email');
  await expect(section.getByRole('link', { name: '795d580' })).toBeVisible();
  await section.getByText('All 64 entries').click();
  await expect(section.getByTestId('entries').locator('tbody tr')).toHaveCount(64);
});

test('the runs, the capture matrix and the normalised forms are there', async ({ page }) => {
  await openProof(page);
  for (const [name, run] of [
    ['Red run', runs.red],
    ['Green run', runs.green],
    ['Catalogue run', runs.catalogue],
  ] as const) {
    await expect(
      page.getByRole('link', { name: `${name} #${run.number}`, exact: true }),
    ).toHaveAttribute('href', run.url);
  }
  await expect(page.getByRole('link', { name: 'Capture matrix' })).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/.+capture-matrix\.md$/,
  );
  const forms = page.locator('#proof-forms');
  await expect(forms).toContainText('trim+lowercase');
  await expect(forms).toContainText('inference');
});

for (const id of ['proof-holdout', 'proof-catalogue']) {
  test(`opening #${id} shows Proof at that section`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto('about:blank');
    await page.goto(`${site.url}#${id}`);
    await expect(page.locator(`#${id}`)).toBeInViewport();
  });
}

test('going from Proof to a Leak Lab anchor scrolls to it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await openProof(page);
  await page.evaluate(() => (location.hash = 'policy'));
  await expect(page.locator('#policy')).toBeInViewport();
});

test('at 375 pixels neither screen scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  expect(await pageFits(page)).toBe(true);
  await openProof(page);
  await page.getByText('All 64 entries').click();
  expect(await pageFits(page)).toBe(true);
});

test('forced colours keep the current screen marked and the tallies drawn', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openProof(page);
  const style = (name: string) =>
    page
      .getByRole('link', { name })
      .evaluate(
        (el) => getComputedStyle(el).borderBottomWidth + getComputedStyle(el).textDecorationLine,
      );
  expect(await style('Proof')).not.toBe(await style('Leak Lab'));
  await expect(page.locator('#proof-recall .tally svg').first()).toBeVisible();
});

const box = (page: Page) => page.getByRole('textbox', { name: 'Request to scan' });
const scanButton = (page: Page) => page.getByRole('button', { name: 'Scan' });
const results = (page: Page) => page.getByTestId('paste-results');

test('the paste box finds in the browser what Node finds (AC18)', async ({ page }) => {
  const email = red.canaries.find((c) => c.type === 'email')!.value.toLowerCase();
  const encoded = Buffer.from(email).toString('base64');
  const req: RequestRecord = {
    id: 'pasted',
    host: 'nobody.localhost',
    method: 'POST',
    url: `http://nobody.localhost/c?em=${encodeURIComponent(email)}`,
    headers: { Host: 'nobody.localhost' },
    bodyText: `{"d":"${encoded}"}`,
    initiator: 'other',
  };
  const policy = loadPolicy(readFileSync('privacy.policy.yml', 'utf8'));
  const node = evaluate(policy, req, scan(req, red.canaries as never));
  expect(node).toHaveLength(2);

  await box(page).fill(
    `POST /c?em=${encodeURIComponent(email)} HTTP/1.1\nHost: nobody.localhost\n\n${req.bodyText}`,
  );
  await scanButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(results(page).getByRole('article')).toHaveCount(node.length);
  await expect(results(page).locator('.finding-title')).toHaveText(
    node.map(
      (v) => `email in the ${v.part}${v.part === 'body' ? '' : ` ${v.partKey}`}: ${v.transform}`,
    ),
  );
  await expect(results(page).locator('mark').last()).toHaveText(encoded);
});

test('the paste box says what happened when there is nothing to show', async ({ page }) => {
  await scanButton(page).click();
  await expect(results(page)).toContainText('raw HTTP request');
  // An error is not a verdict, so it has no icon; a verdict has an icon and a word.
  const verdict = results(page).getByRole('status');
  await expect(verdict.locator('svg')).toHaveCount(0);
  await box(page).fill('http://pixel.adco.localhost/c?v=1');
  await scanButton(page).click();
  await expect(verdict).toContainText('PASS: No planted value was found');
  await expect(verdict.locator('svg[data-icon="pass"]')).toBeVisible();
  const email = red.canaries.find((c) => c.type === 'email')!.value;
  await box(page).fill(`http://api.prequal.localhost/?e=${email}`);
  await scanButton(page).click();
  await expect(verdict).toContainText('PASS: No violation');
  await expect(verdict.locator('svg[data-icon="pass"]')).toBeVisible();
  await expect(results(page).getByRole('article')).toHaveCount(0);
  await box(page).fill(`http://pixel.adco.localhost/?e=${email}`);
  await scanButton(page).click();
  await expect(verdict).toContainText('FAIL: 1 finding');
  await expect(verdict.locator('svg[data-icon="fail"]')).toBeVisible();
});

test('the paste box survives a large binary body', async ({ page }) => {
  test.setTimeout(30_000);
  const noise = Array.from({ length: 200_000 }, (_, i) =>
    String.fromCharCode((i * 7919) % 256),
  ).join('');
  await box(page).fill(`POST http://nobody.localhost/ HTTP/1.1\n\n${noise}`);
  await scanButton(page).click();
  await expect(results(page)).toContainText('No planted value was found', { timeout: 10_000 });
});
