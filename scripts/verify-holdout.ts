// The sealed hold-out (AC13, design section 6): checks `catalogue/holdout.yml` against the SHA-256
// committed with the catalogue, plays each entry through the demo under capture and writes the
// score to `holdout-results/holdout-result.json`. On a checkout whose site data holds a result the
// file is only checked, not scored; an older commit without one would score it again. Exits 1 if
// the hash differs, the file is invalid, the demo vendors cannot play an entry, or the run itself
// fails. A missed leak is not a failure: the hold-out is published, not gated.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { parse } from 'yaml';
import { score, type Count, type FindingsJson } from '../packages/core/src';
import { interpret, startDemoServer } from '../apps/demo/src';
import {
  joinRuns,
  loadDefaultPolicy,
  observe,
  plant,
  runFlow,
  runMeta,
  toFindingsJson,
  validateFindings,
  type Load,
} from '../packages/fixture/src';
import { validateEntries, type CatalogueEntry } from './validate-catalogue';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RESULT = 'holdout-result.json';

export function verifyHoldout(fileBytes: Uint8Array, expectedSha256: string): boolean {
  return createHash('sha256').update(fileBytes).digest('hex') === expectedSha256.trim();
}

/** Writes a result file that does not exist yet; a first score is never replaced. */
export function saveResult(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, text, { flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    throw new Error(`${path} already exists: a first score is never overwritten`, { cause: err });
  }
}

/**
 * The entries that would need new vendor code to be played. A leak or control must be one the
 * interpreter can send. A `via` entry's declared send is looked up in the main catalogue only, so
 * a hold-out cannot have one.
 */
export function unplayable(entries: CatalogueEntry[]): { id: string; reason: string }[] {
  const canaries = plant();
  return entries.flatMap((entry) => {
    if (entry.kind === 'unrealisable') return [];
    if (entry.via) return [{ id: entry.id, reason: `a "via: ${entry.via}" send` }];
    if (entry.kind === 'blind_spot') return [];
    try {
      interpret(entry, canaries);
      return [];
    } catch (err) {
      return [{ id: entry.id, reason: err instanceof Error ? err.message : String(err) }];
    }
  });
}

/** What is published: the score, and each entry's outcome. No canary and no captured bytes. */
export function holdoutResult(json: FindingsJson, entries: CatalogueEntry[], sha256: string) {
  const scored = score(json, entries);
  const rows = new Map((json.catalogue_results ?? []).map((row) => [row.entry_id, row]));
  const controls = entries.filter((e) => e.kind === 'control');
  const recall = Object.values(scored.byCategory).reduce<Count>(
    (sum, c) => ({ hit: sum.hit + c.hit, total: sum.total + c.total }),
    { hit: 0, total: 0 },
  );
  return {
    holdout_sha256: sha256,
    git_sha: json.git_sha,
    run_id: json.run_id,
    ci_run_url: json.ci_run_url,
    scored_at: json.started_at,
    browser: json.browser,
    recall,
    by_category: scored.byCategory,
    missed: scored.missed,
    controls: {
      total: controls.length,
      false_positives: controls.filter((c) => score(json, [c]).falsePositives).map((c) => c.id),
    },
    entries: entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      category: e.category,
      data_type: e.dataType,
      actual: rows.get(e.id)?.actual ?? null,
    })),
  };
}

export type HoldoutResult = ReturnType<typeof holdoutResult>;

/** One page load per entry, as the catalogue run does it. */
async function play(entries: CatalogueEntry[]): Promise<FindingsJson> {
  const canaries = plant();
  const policy = loadDefaultPolicy();
  const meta = runMeta(process.env);
  const demo = await startDemoServer({ port: 0, entries });
  try {
    const browser = await chromium.launch();
    try {
      const loads: Load[] = [];
      const results = [];
      for (const entry of entries) {
        const run = await runFlow(browser, demo, entry.id, canaries, policy);
        results.push(observe(entry, run));
        loads.push({ ...run, entryId: entry.id });
      }
      const json = toFindingsJson({
        ...meta,
        browser: `chromium ${browser.version()}`,
        policy,
        canaries,
        ...joinRuns(loads),
        catalogueResults: results,
      });
      const problems = validateFindings(json);
      if (problems.length) throw new Error(`findings JSON is invalid: ${problems.join('; ')}`);
      return json;
    } finally {
      await browser.close();
    }
  } finally {
    await demo.close();
  }
}

function summary(r: HoldoutResult): string {
  const cell = ({ hit, total }: Count) => `${hit} / ${total}`;
  const list = (ids: string[]) => (ids.length ? ids.join(', ') : 'none');
  return [
    '### Sealed hold-out, first score (published, not gated)',
    '',
    '| Category | Recall |',
    '| --- | --- |',
    ...Object.entries(r.by_category)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, c]) => `| ${name} | ${cell(c)} |`),
    `| **all leaks** | **${cell(r.recall)}** |`,
    '',
    `- Missed leaks: ${list(r.missed)}`,
    `- Controls with a violation: ${list(r.controls.false_positives)} (of ${r.controls.total})`,
    '',
  ].join('\n');
}

async function scoreSealed(paths: Record<string, string>): Promise<void> {
  const bytes = readFileSync(paths['file']!);
  const sha256 = readFileSync(paths['hash']!, 'utf8').trim();
  if (!verifyHoldout(bytes, sha256))
    throw new Error(`${paths['file']}: SHA-256 differs from the one committed with the catalogue`);
  if (existsSync(paths['recorded']!)) {
    process.stdout.write(`${paths['recorded']}: already recorded, the first score stands\n`);
    return;
  }

  const parsed: unknown = parse(bytes.toString('utf8'));
  const problems = validateEntries(parsed);
  if (problems.length) throw new Error(`the hold-out file is invalid: ${problems.join('; ')}`);
  const entries = parsed as CatalogueEntry[];
  if (new Set(entries.map((e) => e.id)).size !== entries.length)
    throw new Error('the hold-out file has a duplicate id');

  const cannot = unplayable(entries);
  if (cannot.length)
    throw new Error(
      `the demo vendors cannot play ${cannot.length} of ${entries.length} entries without new ` +
        `code, so the hold-out is dropped, not scored (design section 6): ` +
        cannot.map((c) => `${c.id}: ${c.reason}`).join('; '),
    );

  const result = holdoutResult(await play(entries), entries, sha256);
  saveResult(join(paths['out']!, RESULT), `${JSON.stringify(result, null, 2)}\n`);
  const text = summary(result);
  const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryFile) appendFileSync(summaryFile, text);
  process.stdout.write(`\n${text}\n`);
}

/** `--file`, `--hash`, `--recorded` and `--out` replace the real paths, for a rehearsal. */
export async function main(args: string[]): Promise<0 | 1> {
  const paths: Record<string, string> = {
    file: join(root, 'catalogue', 'holdout.yml'),
    hash: join(root, 'catalogue', 'holdout.sha256'),
    recorded: join(root, 'apps', 'site', 'src', 'data', RESULT),
    out: join(root, 'holdout-results'),
  };
  try {
    for (let i = 0; i < args.length; i += 2) {
      const name = args[i]!.replace(/^--/, '');
      const value = args[i + 1];
      if (!(name in paths) || value === undefined)
        throw new Error('usage: verify-holdout.ts [--file|--hash|--recorded|--out <path>]...');
      paths[name] = value;
    }
    await scoreSealed(paths);
    return 0;
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
