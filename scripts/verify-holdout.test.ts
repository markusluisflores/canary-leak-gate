import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FindingsJson } from '../packages/core/src';
import { holdoutResult, main, saveResult, unplayable, verifyHoldout } from './verify-holdout';
import type { CatalogueEntry } from './validate-catalogue';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const bytes = (text: string) => new TextEncoder().encode(text);

const entry = (over: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
  id: 'fake-leak',
  kind: 'leak',
  category: 'plain',
  vendor: 'analytics',
  dataType: 'email',
  transport: 'fetch',
  bodyType: 'none',
  part: 'query',
  partKey: 'em',
  transform: [{ op: 'trim' }],
  expected: 'finding',
  expectedHost: 'analytics.metricly.localhost',
  source: 'invented',
  ...over,
});

const cookie = entry({ id: 'fake-cookie', part: 'cookie' });

let dir: string;
let out: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'holdout-'));
  out = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((s) => (out.push(String(s)), true));
  vi.spyOn(process.stderr, 'write').mockImplementation((s) => (out.push(String(s)), true));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** The arguments of a run on a file written here; YAML reads JSON. */
function sealed(entries: unknown, hashOf?: string): string[] {
  const text = JSON.stringify(entries);
  writeFileSync(join(dir, 'holdout.yml'), text);
  writeFileSync(join(dir, 'holdout.sha256'), `${sha(hashOf ?? text)}\n`);
  return [
    ...['--file', join(dir, 'holdout.yml')],
    ...['--hash', join(dir, 'holdout.sha256')],
    ...['--recorded', join(dir, 'recorded.json')],
    ...['--out', join(dir, 'out')],
  ];
}

describe('verifyHoldout', () => {
  it('hash match returns true', () => {
    expect(verifyHoldout(bytes('made\n'), sha('made\n'))).toBe(true);
    expect(verifyHoldout(bytes('made\n'), `${sha('made\n')}\n`)).toBe(true);
  });

  it('one changed byte returns false', () => {
    expect(verifyHoldout(bytes('made\r'), sha('made\n'))).toBe(false);
  });
});

describe('saveResult', () => {
  it('result file refuses overwrite', () => {
    const path = join(dir, 'deep', 'result.json');
    saveResult(path, 'first\n');
    expect(() => saveResult(path, 'second\n')).toThrow(/never overwritten/);
    expect(readFileSync(path, 'utf8')).toBe('first\n');
  });
});

describe('unplayable', () => {
  it('names each leak or control the vendors cannot send, and nothing else', () => {
    const list = [
      entry(),
      cookie,
      entry({ id: 'fake-via', kind: 'blind_spot', expected: 'miss', via: 'webSocket' }),
      entry({ id: 'fake-unreal', kind: 'unrealisable', expected: 'miss', part: 'cookie' }),
    ];
    expect(unplayable(list).map((p) => p.id)).toEqual(['fake-cookie', 'fake-via']);
  });
});

describe('main, before anything is scored', () => {
  it('refuses a file that does not match the hash', async () => {
    expect(await main(sealed([entry()], 'other'))).toBe(1);
    expect(out.join('')).toMatch(/SHA-256/);
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });

  it('keeps the first score once one is recorded', async () => {
    const args = sealed([entry()]);
    writeFileSync(join(dir, 'recorded.json'), '{}');
    expect(await main(args)).toBe(0);
    expect(out.join('')).toMatch(/first score stands/);
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });

  it('reports a set the vendors cannot play, and scores nothing', async () => {
    expect(await main(sealed([entry(), cookie]))).toBe(1);
    expect(out.join('')).toMatch(/fake-cookie.*cookie/s);
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });

  it('refuses an invalid file', async () => {
    expect(await main(sealed([{ id: 'fake' }]))).toBe(1);
    expect(existsSync(join(dir, 'out'))).toBe(false);
  });
});

describe('holdoutResult', () => {
  it('records recall by category, the misses and the controls reported', () => {
    const entries = [
      entry({ id: 'hit' }),
      entry({ id: 'miss', category: 'hashed', dataType: 'phone' }),
      entry({ id: 'quiet', kind: 'control', category: 'control', expected: 'none' }),
      entry({ id: 'loud', kind: 'control', category: 'control', expected: 'none' }),
    ];
    const row = (entry_id: string, kind: string, actual: string) => ({
      entry_id,
      kind,
      expected: kind === 'leak' ? 'finding' : 'none',
      actual,
      reached: true,
      result: 'pass',
    });
    const json = {
      run_id: '7',
      git_sha: 'abc',
      ci_run_url: 'https://github.com/o/r/actions/runs/7',
      started_at: '2026-12-23T00:00:00.000Z',
      browser: 'chromium 1',
      requests: [],
      findings: [],
      catalogue_results: [
        row('hit', 'leak', 'finding'),
        row('miss', 'leak', 'none'),
        row('quiet', 'control', 'none'),
        row('loud', 'control', 'finding'),
      ],
    } as unknown as FindingsJson;

    expect(holdoutResult(json, entries, 'f'.repeat(64))).toMatchObject({
      holdout_sha256: 'f'.repeat(64),
      git_sha: 'abc',
      run_id: '7',
      scored_at: '2026-12-23T00:00:00.000Z',
      recall: { hit: 1, total: 2 },
      by_category: { plain: { hit: 1, total: 1 }, hashed: { hit: 0, total: 1 } },
      missed: ['miss'],
      controls: { total: 2, false_positives: ['loud'] },
      entries: [
        { id: 'hit', kind: 'leak', category: 'plain', data_type: 'email', actual: 'finding' },
        { id: 'miss', actual: 'none' },
        { id: 'quiet', actual: 'none' },
        { id: 'loud', actual: 'finding' },
      ],
    });
  });
});
