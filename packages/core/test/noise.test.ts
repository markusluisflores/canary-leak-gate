import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scan, type Canary, type RequestRecord } from '../src/index';

// Seed 4.3: random requests, scanned for canaries that were never planted in any of them.
const SEED = Number(process.env.SEED ?? 20261214);
const REQUESTS = 10_000;

/** mulberry32: a small seeded generator, so that a failure can be run again. */
function generator(seed: number) {
  let state = seed >>> 0;
  return (below: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

const random = generator(SEED);
const from = (alphabet: string, length: number) =>
  Array.from({ length }, () => alphabet[random(alphabet.length)]).join('');
const word = () => from('abcdefghijklmnopqrstuvwxyz', 7 + random(4));
const digits = (length: number) => from('0123456789', length);
const postalLetter = () => from('ABCEGHJKLMNPRSTVXY', 1);

const canaries = (): Canary[] => [
  { type: 'email', value: `Canary.${word()}@Example.Test` },
  { type: 'phone', value: `(403) 555-01${digits(2)}` },
  { type: 'sin', value: `0${digits(2)} ${digits(3)} ${digits(3)}` },
  {
    type: 'postal',
    value: `${postalLetter()}${digits(1)}${postalLetter()} ${digits(1)}${postalLetter()}${digits(1)}`,
  },
  { type: 'name', value: `${word()} ${word()}` },
];

/** Values of the same shapes as the canaries, belonging to nobody in the run. */
const decoy = () =>
  [
    () => `Canary.${word()}@Example.Test`,
    () => `+1${digits(10)}`,
    () => String(1_700_000_000_000 + random(100_000_000)),
    () => digits(9),
    () => `${postalLetter()}${digits(1)}${postalLetter()}${digits(1)}${postalLetter()}${digits(1)}`,
    () => `${word()} ${word()}`,
    () => createHash('sha256').update(word()).digest('hex'),
    () => from('0123456789abcdef', 2 * (8 + random(40))),
    () => Buffer.from(from('abcdefghij 0123456789', 4 + random(40))).toString('base64url'),
    () => Buffer.from(Array.from({ length: 24 }, () => random(256))).toString('base64'),
  ][random(10)]!();

const blob = (depth: number): string => {
  const pick = depth > 2 ? 0 : random(6);
  if (pick === 0) return decoy();
  if (pick === 1) return JSON.stringify({ [word()]: blob(depth + 1), n: Number(digits(9)) });
  if (pick === 2) return Buffer.from(blob(depth + 1)).toString('base64');
  if (pick === 3) return Buffer.from(blob(depth + 1)).toString('hex');
  if (pick === 4) return encodeURIComponent(blob(depth + 1));
  return `${word()}=${blob(depth + 1)}&${word()}=${blob(depth + 1)}`;
};

const noise = (id: number): RequestRecord => ({
  id: String(id),
  host: 'analytics.metricly.localhost',
  method: 'POST',
  url: `http://analytics.metricly.localhost/e/${decoy().replaceAll(' ', '%20')}?q=${encodeURIComponent(blob(1))}`,
  headers: {
    'content-type': ['application/json', 'application/x-www-form-urlencoded', 'text/plain'][
      random(3)
    ]!,
    cookie: `sid=${blob(1)}`,
    'x-trace': blob(1),
  },
  bodyText: blob(0),
  initiator: 'beacon',
});

describe('synthetic noise', () => {
  it(`gives no findings over ${REQUESTS} requests`, { timeout: 240_000 }, () => {
    process.stdout.write(`noise test seed: ${SEED}\n`);
    const found = [];
    for (let i = 0; i < REQUESTS; i++) {
      const req = noise(i);
      const hits = scan(req, canaries());
      if (hits.length > 0) found.push({ req, hits });
    }
    expect(found).toEqual([]);
  });
});
