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
