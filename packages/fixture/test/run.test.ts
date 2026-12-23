import type { RequestRecord, Violation } from '@canary-leak-gate/core';
import type { CatalogueEntry, Received } from '@canary-leak-gate/demo';
import { describe, expect, it } from 'vitest';
import { joinRuns, observe, runMeta, scoreSummary } from '../src/run';

const request = (id: string, host: string) => ({ id, host }) as RequestRecord;
const violation = (requestId: string, canaryType = 'email', transform = 'typed(email)') =>
  ({ requestId, canaryType, transform }) as Violation;
const received = (host: string) => ({ host }) as Received;
const entry = (kind: CatalogueEntry['kind'], id = 'e') =>
  ({
    id,
    kind,
    expected: kind === 'leak' ? 'finding' : kind === 'control' ? 'none' : 'miss',
    expectedHost: 'pixel.adco.localhost',
    dataType: 'email',
    transform: [],
  }) as unknown as CatalogueEntry;

describe('joinRuns', () => {
  it('renumbers ids in requests and violations alike and sets entryId on every request', () => {
    const load = (entryId: string) => ({
      entryId,
      requests: [request('r1', 'a.localhost'), request('r2', 'b.localhost')],
      violations: [violation('r2')],
    });
    const joined = joinRuns([load('one'), load('two')]);
    expect(joined.requests.map((r) => [r.id, r.entryId])).toEqual([
      ['r1', 'one'],
      ['r2', 'one'],
      ['r3', 'two'],
      ['r4', 'two'],
    ]);
    expect(joined.violations.map((v) => v.requestId)).toEqual(['r2', 'r4']);
  });

  it('leaves entryId off a load that played no entry', () => {
    const joined = joinRuns([{ requests: [request('r1', 'a.localhost')], violations: [] }]);
    expect(joined.requests[0]).not.toHaveProperty('entryId');
  });

  it('refuses a violation of a request its own load does not list', () => {
    expect(() => joinRuns([{ requests: [], violations: [violation('r1')] }])).toThrow(/r1/);
  });
});

describe('observe', () => {
  const load = {
    requests: [request('r1', 'pixel.adco.localhost'), request('r2', 'api.prequal.localhost')],
    violations: [violation('r1')],
    received: [received('pixel.adco.localhost')],
  };

  it('a finding is a violation on the expected host, reached is a sink record there', () => {
    expect(observe(entry('leak'), load)).toMatchObject({
      actual: 'finding',
      reached: true,
      result: 'pass',
    });
  });

  it('a violation on another host is not the entry’s finding', () => {
    const other = { ...load, violations: [violation('r2')] };
    expect(observe(entry('leak'), other)).toMatchObject({ actual: 'none', result: 'fail' });
  });

  const with_ = (...ops: string[]) =>
    ({ ...entry('leak'), transform: ops.map((op) => ({ op })) }) as CatalogueEntry;
  const found = (e: CatalogueEntry, canaryType: string, transform: string) =>
    observe(e, { ...load, violations: [violation('r1', canaryType, transform)] }).actual;

  it('a leak is found only as its own data type', () => {
    expect(found(entry('leak'), 'phone', 'typed(phone)')).toBe('none');
  });

  it('the local part alone does not find a leak of the whole email', () => {
    expect(found(entry('leak'), 'email', 'local-part(email)')).toBe('none');
    expect(found(with_('local_part'), 'email', 'local-part(email)')).toBe('finding');
  });

  it('part of a name finds only a leak of that part', () => {
    const named = (...transform: CatalogueEntry['transform']) =>
      ({ ...entry('leak'), dataType: 'name', transform }) as CatalogueEntry;
    const part = (which: string) => ({ op: 'name_part', args: { part: which } }) as const;
    const got = (e: CatalogueEntry, transform: string) => found(e, 'name', transform);
    for (const e of [named(), named(part('full')), named(part('joined'))]) {
      expect(got(e, 'first(name)')).toBe('none');
      expect(got(e, 'sha256(last-lowercase(name)) hex')).toBe('none');
      expect(got(e, 'hex(first-no-punct(name))')).toBe('none');
      expect(got(e, 'full-lowercase(name)')).toBe('finding');
    }
    expect(got(named(part('first')), 'first-lowercase(name)')).toBe('finding');
    expect(got(named(part('first')), 'last(name)')).toBe('none');
    expect(got(named(part('last')), 'last-no-punct(name)')).toBe('finding');
    expect(got(named(part('last')), 'first(name)')).toBe('none');
  });

  it('a hashed leak is found only under its own hash, and a plain one under none', () => {
    const hashed = with_('lowercase', 'sha256');
    expect(found(hashed, 'email', 'sha256(trim+lowercase(email)) hex')).toBe('finding');
    expect(found(hashed, 'email', 'trim+lowercase(email)')).toBe('none');
    expect(found(hashed, 'email', 'sha1(trim+lowercase(email)) hex')).toBe('none');
    expect(found(entry('leak'), 'email', 'md5(typed(email)) hex')).toBe('none');
    expect(found(entry('leak'), 'email', 'hex(typed(email))')).toBe('finding');
  });

  it('any violation on the host is a finding for a control or a blind spot', () => {
    const load_ = { ...load, violations: [violation('r1', 'phone', 'typed(phone)')] };
    expect(observe(entry('control'), load_).actual).toBe('finding');
    expect(observe(entry('blind_spot'), load_).actual).toBe('finding');
  });

  it('a leak or control whose send never reached its host is a harness error, not a result', () => {
    const unsent = { ...load, violations: [], received: [] };
    expect(() => observe(entry('control'), unsent)).toThrow(/harness error.*never reached/);
    expect(() => observe(entry('leak'), unsent)).toThrow(/never reached/);
  });

  it('a blind spot nothing reached is not exercised', () => {
    const unsent = { ...load, violations: [], received: [] };
    expect(observe(entry('blind_spot'), unsent)).toMatchObject({ outcome: 'notExercised' });
    expect(observe(entry('unrealisable'), unsent)).not.toHaveProperty('outcome');
  });
});

describe('runMeta', () => {
  it('names the run and the head commit from the Actions environment', () => {
    const meta = runMeta({
      GITHUB_RUN_ID: '42',
      GITHUB_SHA: 'merge-sha',
      HEAD_SHA: 'head-sha',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'o/r',
    });
    expect(meta).toMatchObject({
      runId: '42',
      gitSha: 'head-sha',
      ciRunUrl: 'https://github.com/o/r/actions/runs/42',
    });
    expect(Date.parse(meta.startedAt)).not.toBeNaN();
  });

  it('says local outside Actions', () => {
    expect(runMeta({})).toMatchObject({ runId: 'local', gitSha: 'local', ciRunUrl: '' });
  });
});

describe('scoreSummary', () => {
  it('lists recall by category, the other counts and the verdict', () => {
    const text = scoreSummary({
      byCategory: { plain: { hit: 3, total: 4 }, hashed: { hit: 2, total: 2 } },
      outOfMatrix: { hit: 1, total: 6 },
      missed: ['leak-x'],
      falsePositives: 0,
      blindSpots: { notExercised: [], missedAsDeclared: [], caughtAlthoughDeclared: [] },
      notRun: [],
      ok: false,
    });
    expect(text).toContain('| hashed | 2 / 2 |');
    expect(text).toContain('| plain | 3 / 4 |');
    expect(text).toContain('| **in-matrix** | **5 / 6** |');
    expect(text).toContain('| out-of-matrix (not gated) | 1 / 6 |');
    expect(text).toContain('Controls with a violation: 0');
    expect(text).toContain('leak-x');
    expect(text).toContain('FAIL');
  });
});
