// Every figure of the Proof screen, worked out from the findings JSON and the catalogue's entries.
import { score, type Count, type FindingsJson } from '@canary-leak-gate/core';
import type { Entry } from './data/entries';

export type CategoryCount = Count & { category: string };

export type Row = Entry & {
  outcome: string;
  /** A leak with no finding, or a control with one. */
  wrong: boolean;
};

const BLIND = {
  notExercised: 'not exercised',
  missedAsDeclared: 'missed as declared',
  caughtAlthoughDeclared: 'caught although declared',
} as const;

const categories = (byCategory: Record<string, Count>): CategoryCount[] =>
  Object.entries(byCategory)
    .map(([category, count]) => ({ category, ...count }))
    .sort((a, b) => a.category.localeCompare(b.category));

export const total = (rows: Count[]): Count =>
  rows.reduce<Count>((n, row) => ({ hit: n.hit + row.hit, total: n.total + row.total }), {
    hit: 0,
    total: 0,
  });

/** Whether the policy lets this host receive the value, so that no finding on it is a violation. */
function allowed(run: FindingsJson, { expectedHost, dataType }: Entry): boolean {
  return run.policy_rules.some((r) => r.host === expectedHost && r.allow.includes(dataType));
}

export function scoreboard(run: FindingsJson, entries: Entry[]) {
  const all = score(run, entries);
  // Scored on their own and as ordinary leaks, so that they too are counted by category.
  const outside = score(
    run,
    entries.filter((e) => e.outOfMatrix).map((e) => ({ ...e, outOfMatrix: false })),
  );
  const results = new Map((run.catalogue_results ?? []).map((r) => [r.entry_id, r]));
  const rows: Row[] = entries.map((entry) => {
    const result = results.get(entry.id);
    const row = (outcome: string, wrong = false): Row => ({ ...entry, outcome, wrong });
    if (!result) return row('not run', true);
    if (entry.kind === 'leak') {
      return result.actual === 'finding' ? row('found') : row('missed', true);
    }
    if (entry.kind === 'control') {
      return score(run, [entry]).falsePositives ? row('reported', true) : row('not reported');
    }
    return row(result.outcome ? BLIND[result.outcome] : 'cannot be produced in a browser');
  });
  const controls = entries.filter((e) => e.kind === 'control');
  return {
    inMatrix: categories(all.byCategory),
    outOfMatrix: categories(outside.byCategory),
    notRun: all.notRun,
    controls: {
      total: controls.length,
      reported: all.falsePositives,
      allowedHost: controls.filter((e) => allowed(run, e)).length,
      cannotFire: weakControls(controls.filter((e) => !allowed(run, e))),
    },
    blindSpots: rows.filter((r) => r.kind === 'blind_spot'),
    unrealisable: rows.filter((r) => r.kind === 'unrealisable'),
    rows,
  };
}

// Why each of these could hardly be reported by any detector, from the entry's own transform.
// Controls sent to an allowed host are counted by the policy instead.
const WEAK: Record<string, string> = {
  'control-analytics-postal-fsa-only':
    'sends three characters of a postal code, under the six-character minimum',
  'control-aichat-redacted-email': 'sends the word [redacted] in place of the email address',
  'control-sessionreplay-redacted-sin': 'sends the word [redacted] in place of the SIN',
  'hold-control-analytics-postal-one-char':
    'sends one character of a postal code, under the six-character minimum',
  'hold-control-aichat-redacted-phone': 'sends the word [redacted] in place of the phone number',
  'hold-control-firstparty-name-allowed': 'sends a name to a host that is allowed to receive it',
};

export const weakControls = (entries: { id: string }[]): { id: string; why: string }[] =>
  entries.flatMap(({ id }) => (WEAK[id] ? [{ id, why: WEAK[id] }] : []));

export type Change = { date: string; entry: string; change: string; reason: string };

/** The body rows of a document's one markdown table; the first two table lines are its header. */
function tableRows(markdown: string): string[][] {
  return markdown
    .split(/\r?\n/)
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim().replaceAll('\\|', '|').replaceAll('`', '')),
    );
}

export function changelogRows(markdown: string): Change[] {
  return tableRows(markdown).map(([date = '', entry = '', change = '', reason = '']) => ({
    date,
    entry,
    change,
    reason,
  }));
}

/** The table of docs/related-tools.md. */
export const relatedTools = (markdown: string): { tool: string; difference: string }[] =>
  tableRows(markdown).map(([tool = '', difference = '']) => ({ tool, difference }));

/** The bullets under "## In short" in docs/limits.md, one to a line. */
export function shortLimits(markdown: string): string[] {
  const section = markdown.split(/^## /m).find((part) => part.startsWith('In short')) ?? '';
  return section
    .split(/\r?\n/)
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2).trim());
}
