import { randomInt } from 'node:crypto';
import type { Canary } from '@canary-leak-gate/core';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = LETTERS.toUpperCase();
const pick = (chars: string, n: number): string =>
  Array.from({ length: n }, () => chars[randomInt(chars.length)]!).join('');
const digits = (n: number): string => pick('0123456789', n);

/** Luhn check digit for a string of digits (the SIN's ninth digit). */
function luhnCheck(first8: string): string {
  let sum = 0;
  for (let i = 0; i < first8.length; i++) {
    let d = Number(first8[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

const capitalise = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/**
 * Fresh fake personal values for one run, as a user types them (seed 4.1). Names are ASCII: no
 * Unicode normalisation forms are listed. A new nonce each call, so a value is never in the demo
 * app's own text. Phone numbers use the reserved 555-01xx range; the SIN starts with 0, which is
 * not issued to individuals the way a leading 1 to 7 is (seed Q9, not a guarantee).
 */
export function plant(): Canary[] {
  const nonce = pick('abcdefghjkmnpqrstuvwxyz23456789', 6);
  const first8 = `0${digits(7)}`;
  const sin = first8 + luhnCheck(first8);
  const postal = `T${randomInt(10)}${pick(UPPER.replace(/[DFIOQUWZ]/g, ''), 1)} ${randomInt(10)}${pick(UPPER.replace(/[DFIOQU]/g, ''), 1)}${randomInt(10)}`;
  return [
    { type: 'email', value: `Canary.${capitalise(nonce)}@Example.Test` },
    { type: 'phone', value: `(403) 555-01${digits(2)}` },
    { type: 'sin', value: `${sin.slice(0, 3)} ${sin.slice(3, 6)} ${sin.slice(6)}` },
    { type: 'postal', value: postal },
    {
      type: 'name',
      value: `${capitalise(pick(LETTERS, 5))}${pick(LETTERS, 4)} ${capitalise(pick(LETTERS, 4))}${pick(LETTERS, 5)}`,
    },
  ];
}
