// AC10 and AC13: each figure on the page equals the one worked out here from the committed JSON.
// The counting is done again here, so that a wrong sum in the site cannot agree with itself.
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { exitCode, MAX_BODY_BYTES } from '../../../packages/core/src/index';
import noise from '../../../packages/core/test/noise.config.json' with { type: 'json' };
import catalogue from '../src/data/catalogue.json' with { type: 'json' };
import green from '../src/data/green.json' with { type: 'json' };
import holdout from '../src/data/holdout-result.json' with { type: 'json' };
import red from '../src/data/red.json' with { type: 'json' };
import runs from '../src/data/runs.json' with { type: 'json' };
import { weakControls } from '../src/proof';
import { serveSite } from './serve';

let site: Awaited<ReturnType<typeof serveSite>>;
test.beforeAll(async () => {
  site = await serveSite();
});
test.afterAll(async () => {
  await site.close();
});

type Entry = { id: string; kind: string; category: string; dataType: string; expectedHost: string };
const read = (folder: string): Entry[] =>
  readdirSync(folder)
    .filter((file) => file.endsWith('.yml'))
    .flatMap((file) => parse(readFileSync(`${folder}/${file}`, 'utf8')) as Entry[]);
const inside = read('catalogue/entries');
const outside = read('catalogue/out-of-matrix');
const entries = [...inside, ...outside];

const results = new Map(catalogue.catalogue_results.map((r) => [r.entry_id, r]));
const found = (e: Entry) => results.get(e.id)!.actual === 'finding';
const leaks = (list: Entry[]) => list.filter((e) => e.kind === 'leak');
const share = (list: Entry[]) => `${list.filter(found).length} of ${list.length}`;

type Counts = { category: string; hit: number; total: number }[];
const sorted = (counts: Counts) => [...counts].sort((a, b) => a.category.localeCompare(b.category));

/** The rows a scoreboard should hold: the total, then each category. */
function rows(title: string, counts: Counts) {
  const sum = (key: 'hit' | 'total') => counts.reduce((n, c) => n + c[key], 0);
  return [{ category: `All ${title}`, hit: sum('hit'), total: sum('total') }, ...counts].map(
    ({ category, hit, total }) => [category, `${hit} of ${total}`, hit, total - hit],
  );
}
const byCategory = (list: Entry[]) =>
  [...new Set(leaks(list).map((e) => e.category))].map((category) => {
    const of = leaks(list).filter((e) => e.category === category);
    return { category, hit: of.filter(found).length, total: of.length };
  });

/** What a scoreboard does show, marks included. */
const shown = (page: Page, section: string) =>
  page
    .locator(`${section} .scoreboard tbody tr`)
    .evaluateAll((trs) =>
      trs.map((tr) => [
        tr.querySelector('th')!.textContent,
        tr.querySelector('.count')!.textContent,
        tr.querySelectorAll('.mark-found').length,
        tr.querySelectorAll('.mark-missed').length,
      ]),
    );

const hostOf = new Map(red.requests.map((r) => [r.id, r.host]));

test('rendered banner numbers equal values computed from the findings JSON (AC10)', async ({
  page,
}) => {
  await page.goto(site.url);
  const heading = page.getByRole('heading', { level: 1 });
  const banner = page.locator('.banner');

  const types = ['email', 'phone', 'sin', 'postal', 'name'].filter((type) =>
    red.findings.some((f) => f.canary_type === type),
  );
  const labels: Record<string, string> = { sin: 'SIN', postal: 'postal code' };
  const planted = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    types.map((type) => labels[type] ?? type),
  );
  const hosts = new Set(red.findings.map((f) => hostOf.get(f.request_id))).size;
  await expect(heading).toHaveText(
    `${red.findings.length} findings: planted ${planted} reached ${hosts} hosts the policy does not allow.`,
  );
  await expect(banner).toContainText(
    `CI run #${runs.red.number} on ${red.started_at.slice(0, 10)}`,
  );

  await page.getByRole('button', { name: 'Green run' }).click();
  expect(green.findings).toHaveLength(0);
  await expect(heading).toHaveText(
    `0 findings in ${green.requests.length} captured requests: no planted value was found on its way to a host the policy does not allow.`,
  );
  await expect(banner).toContainText(
    `CI run #${runs.green.number} on ${green.started_at.slice(0, 10)}`,
  );
});

test('rendered Proof numbers equal values computed from the findings JSON (AC10)', async ({
  page,
}) => {
  await page.goto(`${site.url}#proof`);
  const main = page.locator('main');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `${share(leaks(inside))} seeded leaks inside the encoding matrix were found, and ${share(leaks(outside))} outside it.`,
  );
  await expect(main).toContainText(
    `catalogue run #${runs.catalogue.number} on ${catalogue.started_at.slice(0, 10)}`,
  );

  expect(await shown(page, '#proof-recall')).toEqual([
    ...rows('inside the matrix', sorted(byCategory(inside))),
    ...rows('outside the matrix', sorted(byCategory(outside))),
  ]);
  const missed = leaks(entries).filter((e) => !found(e));
  await expect(page.locator('#proof-recall')).toContainText(`Missed leaks (${missed.length})`);
  await expect(page.locator('#proof-recall li')).toHaveCount(missed.length);

  const controls = entries.filter((e) => e.kind === 'control');
  const entryOf = new Map(catalogue.requests.map((r) => [r.id, r.entry_id]));
  const violating = new Set(catalogue.findings.map((f) => entryOf.get(f.request_id)));
  const reported = controls.filter((e) => found(e) || violating.has(e.id));
  const mayReceive = (e: Entry) =>
    catalogue.policy_rules.some(
      (r) => r.host === e.expectedHost && (r.allow as string[]).includes(e.dataType),
    );
  const allowed = controls.filter(mayReceive);
  // Which controls could not fire is a judgement listed by hand in proof.ts; only the sum is here.
  const cannotFire = weakControls(controls.filter((e) => !mayReceive(e)));
  const section = page.locator('#proof-controls');
  await expect(section).toContainText(
    `Violations on ${reported.length} of ${controls.length} controls in the catalogue run.`,
  );
  await expect(section).toContainText(
    `${allowed.length + cannotFire.length} of the ${controls.length} could hardly fail`,
  );
  await expect(section).toContainText(`${allowed.length} send to a host`);
  await expect(section.locator('li')).toHaveCount(cannotFire.length);
  await expect(section).toContainText(`scans ${noise.requests.toLocaleString('en')} random`);

  const blind = entries.filter((e) => e.kind === 'blind_spot');
  await expect(page.locator('#proof-blind-spots h2')).toHaveText(
    `Declared blind spots (${blind.length})`,
  );
  const words: Record<string, string> = {
    notExercised: 'not exercised',
    missedAsDeclared: 'missed as declared',
    caughtAlthoughDeclared: 'caught although declared',
  };
  for (const { id } of blind) {
    const row = page.locator('#proof-blind-spots tbody tr').filter({ hasText: id });
    const { outcome } = results.get(id) as { outcome?: string };
    await expect(row.locator('td').nth(1)).toHaveText(words[outcome!]!);
  }

  await expect(page.locator('#proof-catalogue summary')).toHaveText(
    `All ${entries.length} entries and what the run showed`,
  );
  await expect(page.getByTestId('entries').locator('tbody tr')).toHaveCount(entries.length);
  for (const [name, label] of [
    ['red', 'Red run'],
    ['green', 'Green run'],
    ['catalogue', 'Catalogue run'],
  ] as const) {
    await expect(page.locator('#proof-runs')).toContainText(`${label} #${runs[name].number}`);
  }
});

test('Proof shows the hold-out first-scoring number of holdout-result.json (AC13)', async ({
  page,
}) => {
  await page.goto(`${site.url}#proof`);
  const section = page.locator('#proof-holdout');
  const { recall, controls, entries: sealed } = holdout;
  await expect(section.getByTestId('holdout-recall')).toHaveText(
    `${recall.hit} of ${recall.total} hold-out leaks found`,
  );
  await expect(section).toContainText(
    `${sealed.length} entries (${recall.total} leaks and ${controls.total} controls)`,
  );
  await expect(section).toContainText(
    `scored on ${holdout.scored_at.slice(0, 10)} at commit ${holdout.git_sha.slice(0, 7)}`,
  );
  await expect(section.getByRole('link', { name: 'The hold-out run' })).toHaveAttribute(
    'href',
    holdout.ci_run_url,
  );
  const counts = Object.entries(holdout.by_category).map(([category, c]) => ({ category, ...c }));
  expect(await shown(page, '#proof-holdout')).toEqual(rows('hold-out', counts));
  await expect(section).toContainText(
    `no category has more than ${Math.max(...counts.map((c) => c.total))} leaks`,
  );
  const reported = controls.false_positives.length;
  await expect(section).toContainText(
    reported === 0
      ? `No violation on any of ${controls.total} controls`
      : `Violations on ${reported} of ${controls.total} controls`,
  );
  const weak = weakControls(sealed).length;
  await expect(section).toContainText(`None of the ${controls.total} is a near-miss`);
  await expect(section).toContainText(`${weak} of the ${controls.total} could hardly be reported`);
  await expect(section).toContainText(`the other ${controls.total - weak} send`);
});

/** The lines of a document that start so, without the start. */
const lines = (path: string, start: string) =>
  readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.startsWith(start))
    .map((line) => line.slice(start.length));

test('the limits and related tools on Proof are those of the documents', async ({ page }) => {
  await page.goto(`${site.url}#proof`);

  const short = readFileSync('docs/limits.md', 'utf8').split('## In short')[1]!.split('\n## ')[0]!;
  const bullets = short
    .split(/\r?\n/)
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));
  expect(bullets.length).toBeGreaterThan(0);
  const limits = page.locator('#proof-limits li');
  await expect(limits).toHaveText(bullets);
  // Its figures are the detector's own.
  const incomplete = exitCode({ violations: 0, policyInvalid: false, captureIncomplete: true });
  await expect(limits.filter({ hasText: 'request body' })).toContainText(
    `over ${MAX_BODY_BYTES / 1024 / 1024} MiB fails the run with exit code ${incomplete}`,
  );

  // Without the header row.
  const rows = lines('docs/related-tools.md', '| ').slice(1);
  const names = rows.filter((row) => !row.startsWith('---')).map((row) => row.split(' | ')[0]!);
  await expect(page.locator('#proof-related tbody th')).toHaveText(names);
  await expect(page.locator('#proof-related')).toContainText('as read on 2026-12-11');
  expect(readFileSync('docs/related-tools.md', 'utf8')).toContain('as read on 2026-12-11');
});
