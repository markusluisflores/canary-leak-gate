import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildNeedles,
  normaliseForms,
  partText,
  scan,
  type Canary,
  type RequestRecord,
} from '../src/index';

// Fixed so that CI runs the same cases every time; set SEED to explore others.
const SEED = Number(process.env.SEED ?? 20261214);

const letters = (min: number, max: number, alphabet = 'abcdefghijklmnopqrstuvwxyz') =>
  fc.array(fc.constantFrom(...alphabet), { minLength: min, maxLength: max }).map((c) => c.join(''));
const digits = (n: number) => letters(n, n, '0123456789');
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

const canary: fc.Arbitrary<Canary> = fc.oneof(
  fc
    .tuple(letters(4, 8), letters(4, 6), fc.constantFrom('', '+t'))
    .map(([a, b, tag]): Canary => ({ type: 'email', value: `${capital(a)}.${b}${tag}@Ex.Test` })),
  digits(2).map((d): Canary => ({ type: 'phone', value: `(403) 555-01${d}` })),
  digits(8).map((d): Canary => ({ type: 'sin', value: `0${d}`.replace(/(...)(...)/, '$1 $2 ') })),
  fc.tuple(letters(3, 3, 'ABCEGHJKLMNPRSTVXY'), digits(3)).map(([a, d]): Canary => ({
    type: 'postal',
    value: `${a[0]}${d[0]}${a[1]} ${d[1]}${a[2]}${d[2]}`,
  })),
  fc
    .tuple(letters(7, 9), letters(7, 9), fc.constantFrom('', 'é'))
    .map(([a, b, e]): Canary => ({ type: 'name', value: `${capital(a)}${e} ${capital(b)}` })),
);

// Node's own hashes, so the oracle does not share code with the needles.
const RENDERINGS: ((text: string) => string)[] = [
  (t) => t,
  (t) => Buffer.from(t).toString('hex'),
  ...['md5', 'sha1', 'sha256', 'sha512'].flatMap((name) =>
    (['hex', 'base64', 'base64url'] as const).map(
      (encoding) => (t: string) => createHash(name).update(t).digest(encoding),
    ),
  ),
];

const LAYERS = {
  url: (s: string) => encodeURIComponent(s),
  base64: (s: string) => Buffer.from(s).toString('base64'),
  base64url: (s: string) => Buffer.from(s).toString('base64url'),
  hex: (s: string) => Buffer.from(s).toString('hex'),
  json: (s: string) => JSON.stringify({ k: 'v', d: s }),
};

// What one step undoes, again without the detector's own decoders.
const UNDO = {
  url: (s: string) => decodeURIComponent(s),
  form: (s: string) => decodeURIComponent(s.replaceAll('+', ' ')),
  base64: (s: string) => Buffer.from(s, 'base64').toString('utf8'),
  base64url: (s: string) => Buffer.from(s, 'base64url').toString('utf8'),
  hex: (s: string) => Buffer.from(s, 'hex').toString('utf8'),
  json: (s: string) => JSON.parse(`"${s}"`) as string,
};

const base: RequestRecord = {
  id: 'p',
  host: 'a.localhost',
  method: 'POST',
  url: 'http://a.localhost/c',
  headers: {},
  initiator: 'fetch',
};

// A path or query holds only what survives a URL as it is; `/` after a slash is a known limit.
const URL_SAFE = /^[A-Za-z0-9._~%!*'()-]+$/;

const PLACEMENTS: Record<string, (v: string) => RequestRecord | undefined> = {
  path: (v) => (URL_SAFE.test(v) ? { ...base, url: `http://a.localhost/e/${v}` } : undefined),
  query: (v) =>
    URL_SAFE.test(v) ? { ...base, url: `http://a.localhost/c?a=1&d=${v}` } : undefined,
  header: (v) => ({ ...base, headers: { 'x-d': v } }),
  cookie: (v) => (/[;]/.test(v) ? undefined : { ...base, headers: { cookie: `a=1; d=${v}` } }),
  body: (v) => ({ ...base, bodyText: v }),
  bytes: (v) => ({ ...base, bodyBytes: new TextEncoder().encode(v) }),
  form: (v) =>
    /[&+]/.test(v)
      ? undefined
      : {
          ...base,
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          bodyText: `a=1&d=${v}`,
        },
  multipart: (v) => ({
    ...base,
    headers: { 'content-type': 'multipart/form-data; boundary=ZzZ' },
    bodyText: `--ZzZ\r\nContent-Disposition: form-data; name="d"\r\n\r\n${v}\r\n--ZzZ--\r\n`,
  }),
};

describe('random canaries through random chains of up to three layers', () => {
  it('are all found, with spans that point at the match', { timeout: 120_000 }, () => {
    fc.assert(
      fc.property(
        canary,
        fc.nat(),
        fc.nat(),
        fc.array(fc.constantFrom(...Object.values(LAYERS)), { maxLength: 3 }),
        fc.constantFrom(...Object.keys(PLACEMENTS)),
        (c, formPick, renderPick, layers, place) => {
          // Seed 4.3: forms under six characters are not searched for.
          const forms = normaliseForms(c).filter((f) => [...f.text].length >= 6);
          const form = forms[formPick % forms.length]!;
          const rendered = RENDERINGS[renderPick % RENDERINGS.length]!(form.text);
          const sent = layers.reduce((s, layer) => layer(s), rendered);
          const req = PLACEMENTS[place]!(sent);
          fc.pre(req !== undefined);
          const found = scan(req!, [c]);
          expect(found.map((f) => f.canaryType)).toContain(c.type);
          // AC2: the raw span is the outermost token, the innermost decoded span is a needle.
          const needles = new Set(buildNeedles([c]).map((n) => n.text.toLowerCase()));
          for (const f of found) {
            const raw = partText(req!, f.part, f.partKey);
            const inner = f.chain.at(-1)?.to ?? raw;
            expect(needles).toContain(inner.slice(f.decodedStart, f.decodedEnd).toLowerCase());
            expect(f.rawEnd).toBeLessThanOrEqual(raw.length);
            const [first] = f.chain;
            if (!first) continue;
            expect(first.from).toEqual([f.rawStart, f.rawEnd]);
            expect(UNDO[first.layer](raw.slice(f.rawStart, f.rawEnd))).toBe(first.to);
          }
        },
      ),
      { seed: SEED, numRuns: 1500 },
    );
  });
});
