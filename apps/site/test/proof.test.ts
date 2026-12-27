import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import catalogueRun from '../src/data/catalogue.json';
import holdout from '../src/data/holdout-result.json';
import order from '../src/data/order.json';
import { entries } from '../src/data/entries';
import { changelogRows, scoreboard, weakControls } from '../src/proof';
import { loadRuns } from '../src/data/load';

const board = scoreboard(loadRuns().catalogue, entries);
const sum = (rows: { hit: number; total: number }[], key: 'hit' | 'total') =>
  rows.reduce((n, row) => n + row[key], 0);
const count = (kind: string) =>
  catalogueRun.catalogue_results.filter((r) => r.kind === kind).length;

describe('scoreboard', () => {
  it('has a row for every entry of the run and no other', () => {
    expect(board.rows.map((r) => r.id).sort()).toEqual(
      catalogueRun.catalogue_results.map((r) => r.entry_id).sort(),
    );
    expect(board.notRun).toEqual([]);
  });

  it('counts recall by category, with the leaks outside the matrix apart and their misses kept', () => {
    const leaks = sum(board.inMatrix, 'total') + sum(board.outOfMatrix, 'total');
    expect(leaks).toBe(count('leak'));
    const outside = entries.filter((e) => e.outOfMatrix);
    expect(sum(board.outOfMatrix, 'total')).toBe(outside.length);
    const found = catalogueRun.catalogue_results.filter(
      (r) => r.kind === 'leak' && r.actual === 'finding',
    );
    expect(sum(board.inMatrix, 'hit') + sum(board.outOfMatrix, 'hit')).toBe(found.length);
    expect(board.rows.filter((r) => r.outcome === 'missed')).toHaveLength(leaks - found.length);
  });

  it('counts the controls, and those sent to a host that may receive the value', () => {
    expect(board.controls.total).toBe(count('control'));
    expect(board.controls.reported).toBe(0);
    expect(board.controls.allowedHost).toBeGreaterThan(0);
    expect(board.controls.allowedHost).toBeLessThan(board.controls.total);
  });

  it('counts the other controls that send nothing a detector could match', () => {
    expect(board.controls.cannotFire.map((c) => c.id).sort()).toEqual([
      'control-aichat-redacted-email',
      'control-analytics-postal-fsa-only',
      'control-sessionreplay-redacted-sin',
    ]);
  });

  it('gives every declared blind spot one of the three outcomes', () => {
    expect(board.blindSpots).toHaveLength(count('blind_spot'));
    expect(new Set(board.blindSpots.map((b) => b.outcome))).toEqual(
      new Set(['not exercised', 'missed as declared', 'caught although declared']),
    );
  });
});

describe('weakControls', () => {
  it('names the three hold-out controls that could hardly fire', () => {
    const weak = weakControls(holdout.entries);
    expect(weak).toHaveLength(3);
    expect(weakControls([])).toEqual([]);
  });
});

describe('changelogRows', () => {
  it('reads the table of the changelog', () => {
    const rows = changelogRows(
      '# T\n\ntext\n\n| Date | Entry | Change | Reason |\n|---|---|---|---|\n| 2026-12-12 | a-b | Now `x \\| y`. | Why. |\n',
    );
    expect(rows).toEqual([
      { date: '2026-12-12', entry: 'a-b', change: 'Now x | y.', reason: 'Why.' },
    ]);
  });
});

describe('commit order (AC1)', () => {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const first = (...args: string[]) =>
    git('log', '--topo-order', '--full-history', '--format=%H', '--', ...args)
      .split('\n')
      .at(-1);

  it('names the first catalogue and detector commits, the one an ancestor of the other', () => {
    const top = git('rev-parse', '--show-toplevel');
    expect(first(`${top}/catalogue/entries`)).toBe(order.catalogue_commit);
    expect(first(`${top}/packages/core`)).toBe(order.core_commit);
    // Throws unless it is an ancestor.
    git('merge-base', '--is-ancestor', order.catalogue_commit, order.core_commit);
  });

  it('names the commit of the one leak added later, still before the detector', () => {
    const file = `${git('rev-parse', '--show-toplevel')}/catalogue/entries`;
    const added = git('log', '--format=%H', `-S${order.added_leak}`, '--', file).split('\n').at(-1);
    expect(added).toBe(order.added_commit);
    git('merge-base', '--is-ancestor', order.added_commit, order.core_commit);
  });
});
