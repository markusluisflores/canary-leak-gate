import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCatalogue } from '../scripts/validate-catalogue';

const catalogue = fileURLToPath(new URL('../catalogue', import.meta.url));

describe('the committed catalogue', () => {
  it('is valid and meets the minimums', () => {
    expect(validateCatalogue(catalogue)).toEqual({ ok: true, errors: [] });
  });

  it('records the sealed hold-out as a SHA-256 and does not contain it', () => {
    expect(readFileSync(`${catalogue}/holdout.sha256`, 'utf8')).toMatch(/^[0-9a-f]{64}\n$/);
    expect(() => readFileSync(`${catalogue}/holdout.yml`)).toThrow();
  });
});
