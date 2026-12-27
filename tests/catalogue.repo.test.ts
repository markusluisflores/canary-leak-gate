import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { validateCatalogue } from '../scripts/validate-catalogue';

const catalogue = fileURLToPath(new URL('../catalogue', import.meta.url));

/** True while the hold-out is still sealed outside, or once its committed bytes match the hash. */
function holdoutMatchesHash(dir: string): boolean {
  const holdout = join(dir, 'holdout.yml');
  if (!existsSync(holdout)) return true;
  const actual = createHash('sha256').update(readFileSync(holdout)).digest('hex');
  return actual === readFileSync(join(dir, 'holdout.sha256'), 'utf8').trim();
}

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('the committed catalogue', () => {
  it('is valid and meets the minimums', () => {
    expect(validateCatalogue(catalogue)).toEqual({ ok: true, errors: [] });
  });

  it('records the sealed hold-out as a SHA-256 that any committed copy matches', () => {
    expect(readFileSync(join(catalogue, 'holdout.sha256'), 'utf8')).toMatch(/^[0-9a-f]{64}\n$/);
    expect(holdoutMatchesHash(catalogue)).toBe(true);
  });
});

// Pinned because the first hold-out score must never be overwritten or hand-edited.
describe('the first hold-out score', () => {
  it('is the committed result of the recorded run, byte for byte', () => {
    const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
    const file = fileURLToPath(
      new URL('../apps/site/src/data/holdout-result.json', import.meta.url),
    );
    const sealed = readFileSync(join(catalogue, 'holdout.sha256'), 'utf8').trim();

    expect(sha256(join(catalogue, 'holdout.yml'))).toBe(sealed);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      holdout_sha256: sealed,
      run_id: '51495111578',
      git_sha: 'c70af5d4bb6283c942006a6afb10c4649f0547a7',
      scored_at: '2026-12-24T02:51:40.346Z',
    });
    expect(sha256(file)).toBe('9ecd8c560e81ac5b45d4fa2bbaa52b4708f5cb7aad91b32b3f1d8e7ca4ca534d');
  });
});

describe('holdoutMatchesHash', () => {
  function sealed(content?: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'holdout-'));
    dirs.push(dir);
    // SHA-256 of the five bytes "made\n".
    const hash = createHash('sha256').update('made\n').digest('hex');
    writeFileSync(join(dir, 'holdout.sha256'), `${hash}\n`);
    if (content !== undefined) writeFileSync(join(dir, 'holdout.yml'), content);
    return dir;
  }

  it('passes while the file is absent', () => {
    expect(holdoutMatchesHash(sealed())).toBe(true);
  });

  it('passes when the bytes match the hash', () => {
    expect(holdoutMatchesHash(sealed('made\n'))).toBe(true);
  });

  it('fails when the bytes differ, even only in line endings', () => {
    expect(holdoutMatchesHash(sealed('made\r\n'))).toBe(false);
  });
});
