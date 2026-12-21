import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { validateCatalogue, validateEntries } from '../scripts/validate-catalogue';

const leak = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'leak',
  category: 'plain',
  vendor: 'analytics',
  dataType: 'email',
  transport: 'fetch',
  bodyType: 'none',
  part: 'query',
  partKey: 'e',
  transform: [],
  expected: 'finding',
  expectedHost: 'analytics.metricly.localhost',
  source: 'invented',
  ...over,
});
const control = (id: string) =>
  leak(id, {
    kind: 'control',
    category: 'control',
    expected: 'none',
    transform: [{ op: 'decoy' }],
  });

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function catalogue(leaks: number, controls: number, shapes = 4, outOfMatrix = 4): string {
  const dir = mkdtempSync(join(tmpdir(), 'catalogue-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'entries'));
  mkdirSync(join(dir, 'out-of-matrix'));
  const entries = [
    ...Array.from({ length: leaks }, (_, i) =>
      leak(
        `leak-${i}`,
        i < shapes ? { category: 'vendor-shape', source: 'https://example.test/doc' } : {},
      ),
    ),
    ...Array.from({ length: controls }, (_, i) => control(`control-${i}`)),
  ];
  writeFileSync(join(dir, 'entries', 'main.yml'), stringify(entries));
  writeFileSync(
    join(dir, 'out-of-matrix', 'oom.yml'),
    stringify(Array.from({ length: outOfMatrix }, (_, i) => leak(`oom-${i}`))),
  );
  return dir;
}

describe('entry schema', () => {
  it('accepts a minimal leak entry', () => {
    expect(validateEntries([leak('a')])).toEqual([]);
  });

  it('rejects an entry with no id', () => {
    const { id, ...noId } = leak('a');
    expect(id).toBe('a');
    expect(validateEntries([noId]).join(' ')).toContain('id');
  });

  it('rejects unknown transport', () => {
    expect(validateEntries([leak('a', { transport: 'websocket' })]).join(' ')).toContain(
      'transport',
    );
  });

  it('rejects an unknown field and an unknown transform op', () => {
    expect(validateEntries([leak('a', { extra: 1 })])).not.toEqual([]);
    expect(validateEntries([leak('a', { transform: [{ op: 'rot13' }] })])).not.toEqual([]);
  });

  it('rejects a transform op with a missing or misspelt argument', () => {
    expect(validateEntries([leak('a', { transform: [{ op: 'sha256' }] })])).not.toEqual([]);
    expect(
      validateEntries([leak('a', { transform: [{ op: 'sha256', args: { rendr: 'hex' } }] })]),
    ).not.toEqual([]);
  });

  it('requires source for category vendor-shape entries', () => {
    expect(validateEntries([leak('a', { category: 'vendor-shape' })]).join(' ')).toContain(
      'source',
    );
  });

  it('requires expected to agree with kind', () => {
    expect(validateEntries([leak('a', { expected: 'none' })])).not.toEqual([]);
  });

  it('rejects a leak no browser setup here can produce', () => {
    expect(validateEntries([leak('a', { transport: 'image', part: 'header' })])).not.toEqual([]);
    expect(validateEntries([leak('a', { part: 'body' })])).not.toEqual([]);
    expect(validateEntries([leak('a', { part: 'cookie' })])).not.toEqual([]);
  });

  it('rejects an expectedHost that is not the vendor host, for every kind', () => {
    const wrong = { expectedHost: 'pixel.adco.localhost' };
    const entries = [
      leak('a', wrong),
      leak('b', { ...control('b'), ...wrong }),
      leak('c', { ...wrong, kind: 'blind_spot', category: 'blind-spot', expected: 'miss' }),
      leak('d', { ...wrong, kind: 'unrealisable', category: 'blind-spot', expected: 'miss' }),
    ];
    for (const entry of entries)
      expect(validateEntries([entry]).join(' ')).toContain('expectedHost');
  });

  it('allows an extra channel only on blind spots and unrealisable entries', () => {
    expect(validateEntries([leak('a', { via: 'webSocket' })])).not.toEqual([]);
    expect(
      validateEntries([
        leak('a', {
          kind: 'blind_spot',
          category: 'blind-spot',
          expected: 'miss',
          via: 'webSocket',
        }),
      ]),
    ).toEqual([]);
  });
});

describe('the unload channel', () => {
  const blind = (over: Record<string, unknown>) =>
    leak('a', { kind: 'blind_spot', category: 'blind-spot', expected: 'miss', ...over });

  it('accepts via unload on a blind spot', () => {
    expect(validateEntries([blind({ via: 'unload' })])).toEqual([]);
  });

  it('rejects via unload on a leak, and an unknown channel on a blind spot', () => {
    expect(validateEntries([leak('a', { via: 'unload' })])).not.toEqual([]);
    expect(validateEntries([blind({ via: 'beforeunload' })])).not.toEqual([]);
  });
});

describe('validateCatalogue', () => {
  it('accepts a catalogue meeting the minimums', () => {
    expect(validateCatalogue(catalogue(12, 8))).toEqual({ ok: true, errors: [] });
  });

  it('fails with fewer than 12 leaks', () => {
    expect(validateCatalogue(catalogue(11, 8)).errors.join(' ')).toContain('12');
  });

  it('fails with fewer than 8 controls', () => {
    expect(validateCatalogue(catalogue(12, 7)).errors.join(' ')).toContain('8');
  });

  it('fails with fewer than 4 cited vendor shapes', () => {
    expect(validateCatalogue(catalogue(12, 8, 3)).ok).toBe(false);
  });

  it('fails when the out-of-matrix set is not 4 to 6 leaks', () => {
    expect(validateCatalogue(catalogue(12, 8, 4, 3)).ok).toBe(false);
    expect(validateCatalogue(catalogue(12, 8, 4, 7)).ok).toBe(false);
  });

  it('fails on a duplicate id', () => {
    const dir = catalogue(12, 8);
    writeFileSync(join(dir, 'entries', 'dup.yml'), stringify([leak('leak-0')]));
    expect(validateCatalogue(dir).errors.join(' ')).toContain('duplicate');
  });
});

describe('validate-catalogue CLI', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/validate-catalogue.ts', ...args], {
      cwd: root,
      encoding: 'utf8',
    });

  function file(entries: unknown[]): string {
    const dir = mkdtempSync(join(tmpdir(), 'cli-'));
    dirs.push(dir);
    const path = join(dir, 'set.yml');
    writeFileSync(path, stringify(entries));
    return path;
  }

  it('validates one file given with --file', () => {
    const result = run('--file', file([leak('made-up-a'), leak('made-up-b')]));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('2 entries: ok');
  });

  it.each([
    ['an empty path', ['--file', '']],
    ['no path', ['--file']],
    ['an unknown argument', ['--fil', 'x.yml']],
    ['a bare path', ['x.yml']],
    ['an extra argument', ['--file', 'x.yml', 'y.yml']],
  ])('fails on %s', (_name, args) => {
    const result = run(...args);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('usage');
  });

  it('fails on a duplicate id in --file mode without printing it', () => {
    const result = run('--file', file([leak('made-up-twin'), leak('made-up-twin')]));
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('duplicate');
    expect(result.stdout + result.stderr).not.toContain('made-up-twin');
  });
});
