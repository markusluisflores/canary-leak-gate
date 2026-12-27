import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scan, type Canary, type RequestRecord } from '../src/index';
import noiseConfig from './noise.config.json' with { type: 'json' };

// Seed 4.3: random requests, scanned for canaries that were never planted in any of them.
const SEED = Number(process.env.SEED ?? 20261214);
// The site's Proof screen reads the same number.
const REQUESTS: number = noiseConfig.requests;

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

type NearMiss = {
  kind: string;
  /** What is sent: one edit away from a canary, and not a match by the rules. */
  miss: string;
  /** The same without the edit, which is a match. */
  hit: string;
  /**
   * Only the boundary rule keeps it from matching. Hex needles have no boundary, so the hex of
   * such a text is a match, and these are never put under a hex layer.
   */
  boundary: boolean;
};

const sha = (text: string, encoding: 'hex' | 'base64') =>
  createHash('sha256').update(text).digest(encoding);

function nearMisses(mine: Canary[]): NearMiss[] {
  const [email, phone, sin, postal, name] = mine.map((c) => c.value) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const otherLetter = (word: string) => word.slice(0, -1) + (word.endsWith('a') ? 'b' : 'a');
  const otherDigit = (run: string) => run.slice(0, -1) + (run.endsWith('1') ? '2' : '1');
  // Not 1, which in front of a phone number is its country code.
  const glued = () => from('023456789', 1);

  const [local, domain] = email.split('@') as [string, string];
  const changed = `${otherLetter(local)}@${domain}`;
  const national = phone.replace(/\D/g, '');
  const dashed = `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`;
  const bare = sin.replaceAll(' ', '');
  const compact = postal.replace(' ', '');
  const [first, last] = name.split(' ') as [string, string];

  const miss = (kind: string, miss: string, hit: string, boundary = false): NearMiss => ({
    kind,
    miss,
    hit,
    boundary,
  });
  return [
    miss('email, one letter changed', changed, email),
    miss('hex of a changed email', Buffer.from(changed.toLowerCase()).toString('hex'), email),
    miss(
      'hash of a changed email',
      sha(changed.toLowerCase(), 'hex'),
      sha(email.toLowerCase(), 'hex'),
    ),
    miss('hash of a changed phone', sha(otherDigit(national), 'base64'), sha(national, 'base64')),
    miss('phone, last digit changed', otherDigit(national), national),
    miss('phone, digit after', national + digits(1), national, true),
    miss('phone, digit before', glued() + national, national, true),
    miss('dashed phone, digit after', dashed + digits(1), dashed, true),
    miss('typed phone, digit after', phone + digits(1), phone, true),
    miss('SIN inside a longer digit run', glued() + bare + digits(2), bare, true),
    miss('spaced SIN, digit after', sin + digits(1), sin, true),
    miss('SIN after a letter', `x${bare}`, bare, true),
    miss('postal code after a letter', `x${compact}`, compact, true),
    miss('postal code before a digit', compact + digits(1), compact, true),
    miss('spaced postal code, flanked', `Q${postal}9`, postal, true),
    miss('name, a letter of each word changed', `${otherLetter(first)} ${otherLetter(last)}`, name),
    // A word of ten letters or more needs no boundary.
    ...(first.length < 10 ? [miss('first name, letter after', `${first}x`, first, true)] : []),
  ];
}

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

/** A decoy, or one time in three a near-miss of the request's own canaries. */
const leaf = (misses: NearMiss[], hexed: boolean) => {
  if (random(3) > 0) return decoy();
  const usable = hexed ? misses.filter((m) => !m.boundary) : misses;
  return usable[random(usable.length)]!.miss;
};

const blob = (depth: number, misses: NearMiss[], hexed = false): string => {
  const pick = depth > 2 ? 0 : random(6);
  const inner = (under = hexed) => blob(depth + 1, misses, under);
  if (pick === 0) return leaf(misses, hexed);
  if (pick === 1) return JSON.stringify({ [word()]: inner(), n: Number(digits(9)) });
  if (pick === 2) return Buffer.from(inner()).toString('base64');
  if (pick === 3) return Buffer.from(inner(true)).toString('hex');
  if (pick === 4) return encodeURIComponent(inner());
  return `${word()}=${inner()}&${word()}=${inner()}`;
};

/** Every kind of near-miss in turn, plain or one layer deep, so that none is left to chance. */
const planted = (id: number, misses: NearMiss[]) => {
  const { miss } = misses[id % misses.length]!;
  return [
    miss,
    Buffer.from(miss).toString('base64'),
    encodeURIComponent(miss),
    JSON.stringify({ v: miss }),
  ][random(4)]!;
};

const noise = (id: number, mine: Canary[]): RequestRecord => {
  const misses = nearMisses(mine);
  const path = leaf(misses, false).replaceAll(' ', '%20');
  return {
    id: String(id),
    host: 'analytics.metricly.localhost',
    method: 'POST',
    url: `http://analytics.metricly.localhost/e/${path}?q=${encodeURIComponent(blob(1, misses))}`,
    headers: {
      'content-type': ['application/json', 'application/x-www-form-urlencoded', 'text/plain'][
        random(3)
      ]!,
      cookie: `sid=${blob(1, misses)}`,
      'x-near': planted(id, misses),
      'x-trace': blob(1, misses),
    },
    bodyText: blob(0, misses),
    initiator: 'beacon',
  };
};

describe('synthetic noise', () => {
  it('has near-misses that are each one edit from a match', () => {
    const post = (bodyText: string): RequestRecord => ({
      id: 'n',
      host: 'analytics.metricly.localhost',
      method: 'POST',
      url: 'http://analytics.metricly.localhost/e',
      headers: {},
      bodyText,
      initiator: 'beacon',
    });
    for (let i = 0; i < 50; i++) {
      const mine = canaries();
      for (const { kind, miss, hit } of nearMisses(mine)) {
        expect(scan(post(miss), mine), `${kind}: ${miss}`).toEqual([]);
        expect(scan(post(hit), mine), `${kind}: ${hit}`).not.toEqual([]);
      }
    }
  });

  it(`gives no findings over ${REQUESTS} requests`, { timeout: 240_000 }, () => {
    process.stdout.write(`noise test seed: ${SEED}\n`);
    const found = [];
    for (let i = 0; i < REQUESTS; i++) {
      const mine = canaries();
      const req = noise(i, mine);
      const hits = scan(req, mine);
      if (hits.length > 0) found.push({ req, hits });
    }
    expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
  });
});
