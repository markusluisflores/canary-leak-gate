// The catalogue run: every entry on its own page load, scored, written to `catalogue-results/`.
// Run with `npm run catalogue`; `playwright.config.ts` leaves it out of `npm run e2e`.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { score, type CatalogueResult } from '@canary-leak-gate/core';
import { CATALOGUE_DIR, loadCatalogue } from '@canary-leak-gate/demo';
import { parse } from 'yaml';
import {
  expect,
  joinRuns,
  loadDefaultPolicy,
  observe,
  runMeta,
  scoreSummary,
  test,
  toFindingsJson,
  toJobSummary,
  validateFindings,
  type Load,
} from '../src';

/** The ids published beside the recall figures and not gated: the `out-of-matrix` folder. */
function outOfMatrixIds(): Set<string> {
  const dir = join(CATALOGUE_DIR, 'out-of-matrix');
  return new Set(
    readdirSync(dir)
      .filter((f) => f.endsWith('.yml'))
      .flatMap((f) => parse(readFileSync(join(dir, f), 'utf8')) as { id: string }[])
      .map((e) => e.id),
  );
}

test('catalogue run', async ({ browser, canary }) => {
  test.setTimeout(10 * 60 * 1000);
  const entries = loadCatalogue();
  const canaries = canary.plant();
  const policy = loadDefaultPolicy();
  const meta = runMeta(process.env);

  const loads: Load[] = [];
  const results: CatalogueResult[] = [];
  for (const entry of entries) {
    await test.step(entry.id, async () => {
      const run = await canary.runFlow(entry.id, canaries);
      results.push(observe(entry, run));
      loads.push({ ...run, entryId: entry.id });
    });
  }

  const json = toFindingsJson({
    ...meta,
    browser: `chromium ${browser.version()}`,
    policy,
    canaries,
    ...joinRuns(loads),
    catalogueResults: results,
  });
  expect(validateFindings(json)).toEqual([]);

  const outOfMatrix = outOfMatrixIds();
  const scored = score(
    json,
    entries.map((e) => ({ ...e, outOfMatrix: outOfMatrix.has(e.id) })),
  );

  const out = 'catalogue-results';
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'findings.json'), JSON.stringify(json));
  const summary = scoreSummary(scored);
  const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
  // The score first: the violation table is long, and a catalogue run's violations are expected.
  if (summaryFile) appendFileSync(summaryFile, `${summary}\n${toJobSummary(json)}`);
  process.stdout.write(`\n${summary}\n`);

  expect(scored.ok, summary).toBe(true);
});
