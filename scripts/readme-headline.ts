// Writes the README's results block from the committed findings JSON: `npm run readme:headline`.
// The counting is the Proof screen's, so the two cannot differ; a test fails if the block is stale.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import type { FindingsJson } from '../packages/core/src';
import type { Entry } from '../apps/site/src/data/entries';
import { scoreboard, total, weakControls } from '../apps/site/src/proof';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const json = <T>(path: string) => JSON.parse(read(path)) as T;

export const README = join(root, 'README.md');
export const START = '<!-- results:start -->';
export const END = '<!-- results:end -->';

const entries = (folder: string, outOfMatrix: boolean): Entry[] =>
  readdirSync(join(root, folder))
    .filter((file) => file.endsWith('.yml'))
    .flatMap((file) => parse(read(`${folder}/${file}`)) as Entry[])
    .map((entry) => ({ ...entry, outOfMatrix }));

type Holdout = {
  recall: { hit: number; total: number };
  by_category: Record<string, { hit: number; total: number }>;
  controls: { total: number; false_positives: string[] };
  entries: { id: string }[];
  scored_at: string;
  ci_run_url: string;
};

export function resultsBlock(): string {
  const run = json<FindingsJson>('apps/site/src/data/catalogue.json');
  const runs = json<Record<string, { number: number; url: string }>>(
    'apps/site/src/data/runs.json',
  );
  const holdout = json<Holdout>('apps/site/src/data/holdout-result.json');
  const board = scoreboard(run, [
    ...entries('catalogue/entries', false),
    ...entries('catalogue/out-of-matrix', true),
  ]);
  const inside = total(board.inMatrix);
  const outside = total(board.outOfMatrix);
  const { controls, blindSpots } = board;
  const weak = controls.allowedHost + controls.cannotFire.length;
  const outcomes = ['missed as declared', 'not exercised', 'caught although declared']
    .map((o) => `${blindSpots.filter((row) => row.outcome === o).length} ${o}`)
    .join(', ');
  const largest = Math.max(...Object.values(holdout.by_category).map((c) => c.total));

  return [
    START,
    '',
    `**${inside.hit} of ${inside.total} seeded leaks inside the encoding matrix were found, and ` +
      `${outside.hit} of ${outside.total} outside it.**`,
    `**Sealed hold-out, scored once: ${holdout.recall.hit} of ${holdout.recall.total} leaks found.**`,
    '',
    `- **Inside the matrix, by category:** ${board.inMatrix
      .map((c) => `${c.category} ${c.hit} of ${c.total}`)
      .join(', ')}.`,
    `- **Hold-out:** ${holdout.entries.length} entries (${holdout.recall.total} leaks and ` +
      `${holdout.controls.total} controls), scored ${holdout.scored_at.slice(0, 10)}, violations on ` +
      `${holdout.controls.false_positives.length} of the controls; ${weakControls(holdout.entries).length} of ` +
      `the ${holdout.controls.total} could hardly be reported by any detector. A small sample: no category has ` +
      `more than ${largest} leaks, so it is not evidence that a category is covered.`,
    `- **Controls:** violations on ${controls.reported} of ${controls.total} in the catalogue run. ` +
      `Weak evidence: ${weak} of them could hardly fail.`,
    `- **Declared blind spots (${blindSpots.length}):** ${outcomes}.`,
    `- **Sources:** [catalogue run #${runs['catalogue']!.number}](${runs['catalogue']!.url}) of ` +
      `${run.started_at.slice(0, 10)} and the [hold-out run](${holdout.ci_run_url}). The entries ` +
      'were written blind, but by this project, on fake vendors.',
    '',
    END,
  ].join('\n');
}

/** The README with its results block replaced. Throws when a marker is missing. */
export function withResults(readme: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < start) throw new Error('README.md has no results markers');
  return readme.slice(0, start) + resultsBlock() + readme.slice(end + END.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(README, withResults(readFileSync(README, 'utf8')));
}
