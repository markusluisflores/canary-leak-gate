import { describe, expect, it } from 'vitest';
import { score, type CatalogueResult, type FindingsJson, type ScoredEntry } from '../src';

const entry = (id: string, kind: ScoredEntry['kind'], category = 'plain'): ScoredEntry => ({
  id,
  kind,
  category,
});

type Row = NonNullable<FindingsJson['catalogue_results']>[number];

const row = (
  id: string,
  kind: CatalogueResult['kind'],
  actual: CatalogueResult['actual'],
  over: Partial<Row> = {},
): Row => ({
  entry_id: id,
  kind,
  expected: kind === 'leak' ? 'finding' : kind === 'control' ? 'none' : 'miss',
  actual,
  reached: true,
  result: 'pass',
  ...over,
});

/** A run of one request per entry; `violating` lists the entries whose load had a violation. */
function run(rows: Row[], violating: string[] = []): FindingsJson {
  return {
    catalogue_results: rows,
    requests: rows.map((r) => ({ id: `${r.entry_id}:r1`, entry_id: r.entry_id })),
    findings: violating.map((id) => ({ request_id: `${id}:r1` })),
  } as unknown as FindingsJson;
}

const catalogue: ScoredEntry[] = [
  entry('leak-a', 'leak', 'plain'),
  entry('leak-b', 'leak', 'hashed'),
  entry('leak-c', 'leak', 'hashed'),
  entry('control-a', 'control', 'control'),
];

const found = [
  row('leak-a', 'leak', 'finding'),
  row('leak-b', 'leak', 'finding'),
  row('leak-c', 'leak', 'finding'),
  row('control-a', 'control', 'none'),
];

describe('score', () => {
  it('gives 100% in-matrix when every leak is found', () => {
    const s = score(run(found, ['leak-a', 'leak-b', 'leak-c']), catalogue);
    expect(s.byCategory).toEqual({ plain: { hit: 1, total: 1 }, hashed: { hit: 2, total: 2 } });
    expect(s.falsePositives).toBe(0);
    expect(s.ok).toBe(true);
  });

  it('a missed leak is counted by its category and is not ok', () => {
    const rows = [found[0]!, row('leak-b', 'leak', 'none'), found[2]!, found[3]!];
    const s = score(run(rows), catalogue);
    expect(s.byCategory['hashed']).toEqual({ hit: 1, total: 2 });
    expect(s.missed).toEqual(['leak-b']);
    expect(s.ok).toBe(false);
  });

  it('counts a finding on a control as a false positive', () => {
    const rows = [...found.slice(0, 3), row('control-a', 'control', 'finding')];
    const s = score(run(rows, ['control-a']), catalogue);
    expect(s.falsePositives).toBe(1);
    expect(s.ok).toBe(false);
  });

  it('counts a violation on any host during a control load as a false positive', () => {
    // `actual` looks only at the expected host, so the row alone says `none`.
    const s = score(run(found, ['control-a']), catalogue);
    expect(s.falsePositives).toBe(1);
    expect(s.ok).toBe(false);
  });

  it('an entry with no result is not a pass', () => {
    const s = score(run(found.slice(1)), catalogue);
    expect(s.byCategory['plain']).toEqual({ hit: 0, total: 1 });
    expect(s.notRun).toEqual(['leak-a']);
    expect(s.ok).toBe(false);
    expect(score(run(found.slice(0, 3)), catalogue).ok).toBe(false); // the control is missing
  });

  it('out-of-matrix leaks are counted apart and do not fail the run', () => {
    const cat = [...catalogue, { ...entry('oom-a', 'leak', 'hashed'), outOfMatrix: true }];
    const s = score(run([...found, row('oom-a', 'leak', 'none', { result: 'fail' })]), cat);
    expect(s.outOfMatrix).toEqual({ hit: 0, total: 1 });
    expect(s.byCategory['hashed']).toEqual({ hit: 2, total: 2 });
    expect(s.missed).toEqual([]);
    expect(s.ok).toBe(true);
  });

  const blind = (
    id: string,
    outcome: Row['outcome'],
    actual: CatalogueResult['actual'],
    reached = true,
  ) => row(id, 'blind_spot', actual, { outcome: outcome!, reached });
  const withBlind = (id: string) => [...catalogue, entry(id, 'blind_spot', 'blind-spot')];

  it('blind spots are excluded from the recall denominator and the controls', () => {
    const rows = [...found, blind('blind-a', 'caughtAlthoughDeclared', 'finding')];
    const s = score(run(rows, ['blind-a']), withBlind('blind-a'));
    expect(Object.keys(s.byCategory).sort()).toEqual(['hashed', 'plain']);
    expect(s.falsePositives).toBe(0);
  });

  it('a blind spot nothing reached is not exercised, makes no claim and does not fail the run', () => {
    const rows = [...found, blind('blind-a', 'notExercised', 'none', false)];
    const s = score(run(rows), withBlind('blind-a'));
    expect(s.blindSpots.notExercised).toEqual(['blind-a']);
    expect(s.blindSpots.missedAsDeclared).toEqual([]);
    expect(s.ok).toBe(true);
  });

  it('a blind spot that was reached with no finding is missed as declared', () => {
    const rows = [...found, blind('blind-a', 'missedAsDeclared', 'none')];
    const s = score(run(rows), withBlind('blind-a'));
    expect(s.blindSpots.missedAsDeclared).toEqual(['blind-a']);
    expect(s.ok).toBe(true);
  });

  it('a reached blind spot with a finding is caught although declared, by name, without failing', () => {
    const id = 'blind-web-worker-sin';
    const rows = [...found, blind(id, 'caughtAlthoughDeclared', 'finding')];
    const s = score(run(rows, [id]), withBlind(id));
    expect(s.blindSpots.caughtAlthoughDeclared).toEqual([id]);
    expect(s.ok).toBe(true);
  });

  it('a blind spot or unrealisable entry that was never run is not ok', () => {
    expect(score(run(found), withBlind('blind-a')).ok).toBe(false);
  });

  it('an empty catalogue is not ok', () => {
    expect(score(run([]), []).ok).toBe(false);
  });
});
