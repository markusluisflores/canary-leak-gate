import { describe, expect, it } from 'vitest';
import { normaliseForms } from '@canary-leak-gate/core';
import { plant } from '../src/canaries';

describe('plant', () => {
  it('gives one canary of each type, in the form a user types', () => {
    const c = plant();
    expect(c.map((x) => x.type)).toEqual(['email', 'phone', 'sin', 'postal', 'name']);
    expect(c[0]!.value).toMatch(/^Canary\.[A-Za-z0-9]{6}@Example\.Test$/);
    expect(c[1]!.value).toMatch(/^\(403\) 555-01\d\d$/);
    expect(c[2]!.value).toMatch(/^0\d\d \d{3} \d{3}$/);
    expect(c[3]!.value).toMatch(/^[A-Z]\d[A-Z] \d[A-Z]\d$/);
    expect(c[4]!.value).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it('gives a Luhn-valid SIN', () => {
    const digits = plant()[2]!.value.replaceAll(' ', '');
    const sum = [...digits].reduce((acc, ch, i) => {
      let d = Number(ch);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      return acc + d;
    }, 0);
    expect(sum % 10).toBe(0);
  });

  it('is fresh on every call and every value normalises to forms', () => {
    const a = plant().map((x) => x.value);
    const b = plant().map((x) => x.value);
    expect(a[0]).not.toBe(b[0]);
    for (const canary of plant()) expect(normaliseForms(canary).length).toBeGreaterThan(0);
  });
});
