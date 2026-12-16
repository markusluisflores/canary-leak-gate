import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isTruncated,
  MAX_BODY_BYTES,
  partText,
  scan,
  type Canary,
  type RequestRecord,
} from '../src/index';

const email: Canary = { type: 'email', value: 'Canary.X7Q2@Example.Test' };
const phone: Canary = { type: 'phone', value: '(403) 555-0142' };
const sin: Canary = { type: 'sin', value: '046 454 286' };
const postal: Canary = { type: 'postal', value: 'T2P 1J9' };
const name: Canary = { type: 'name', value: 'Quorvalen Tessbrook' };
const all = [email, phone, sin, postal, name];

const lower = 'canary.x7q2@example.test';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const utf8 = new TextEncoder();

const request = (over: Partial<RequestRecord> = {}): RequestRecord => ({
  id: 'r1',
  host: 'pixel.adco.localhost',
  method: 'POST',
  url: 'http://pixel.adco.localhost/collect',
  headers: {},
  initiator: 'fetch',
  ...over,
});

const post = (body: string, contentType = 'text/plain') =>
  request({ headers: { 'content-type': contentType }, bodyText: body });

const types = (req: RequestRecord, canaries = all) => scan(req, canaries).map((f) => f.canaryType);

describe('plain values', () => {
  it('finds a plain email in a query value', () => {
    const url = `http://a.localhost/p?x=1&em=${lower}`;
    const found = scan(request({ url }), [email]);
    expect(found).toHaveLength(1);
    const query = url.slice(url.indexOf('?') + 1);
    expect(found[0]).toMatchObject({
      requestId: 'r1',
      part: 'query',
      partKey: 'em',
      canaryType: 'email',
      transform: 'trim+lowercase(email)',
      chain: [],
      location: 'plain',
      truncated: false,
    });
    const f = found[0]!;
    expect(query.slice(f.rawStart, f.rawEnd)).toBe(lower);
    expect([f.decodedStart, f.decodedEnd]).toEqual([f.rawStart, f.rawEnd]);
  });

  it('matches email and postal code in any case, but not a name', () => {
    expect(types(post(lower.toUpperCase()))).toEqual(['email']);
    expect(types(post('t2P 1j9'))).toEqual(['postal']);
    expect(types(post('qUORVALEN tESSBROOK'))).toEqual([]);
  });

  it('finds a value in the path, a header, a cookie and a parameter name', () => {
    const found = scan(
      request({
        url: `http://a.localhost/u/${lower}?${lower}=1`,
        headers: { 'x-user': lower, Cookie: `a=1; em=${lower}` },
      }),
      [email],
    );
    expect(found.map((f) => [f.part, f.partKey])).toEqual([
      ['path', ''],
      ['query', lower],
      ['header', 'x-user'],
      ['cookie', 'em'],
    ]);
    const cookie = found[3]!;
    expect(`a=1; em=${lower}`.slice(cookie.rawStart, cookie.rawEnd)).toBe(lower);
  });

  it('decodes a percent-encoded parameter name in partKey', () => {
    const url = 'http://a.localhost/p?user%5Bem%5D=canary.x7q2%40example.test';
    expect(scan(request({ url }), [email])[0]).toMatchObject({ partKey: 'user[em]' });
  });
});

describe('hashed values', () => {
  it('finds a sha256 email in a form body ud[em]', () => {
    const body = `ev=Lead&ud[em]=${sha256(lower)}`;
    const found = scan(post(body, 'application/x-www-form-urlencoded'), all);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      part: 'body',
      partKey: 'ud[em]',
      canaryType: 'email',
      transform: 'sha256(trim+lowercase(email)) hex',
      chain: [],
    });
    expect(body.slice(found[0]!.rawStart, found[0]!.rawEnd)).toBe(sha256(lower));
  });

  it('names the hex of a value', () => {
    const hex = Buffer.from(lower).toString('hex');
    expect(scan(post(hex), [email])[0]!.transform).toBe('hex(trim+lowercase(email))');
  });
});

describe('token boundaries', () => {
  it('ignores SIN digits inside a 13-digit timestamp', () => {
    expect(types(post('{"ts":1704604542869}'), [sin])).toEqual([]);
  });

  it('ignores a postal code flanked by letters or digits', () => {
    expect(types(post('xT2P1J9 T2P1J9x 7T2P1J9 T2P1J97'), [postal])).toEqual([]);
    expect(types(post('(T2P1J9)'), [postal])).toEqual(['postal']);
  });
});

describe('decoding chains', () => {
  it('finds a value three layers deep and lists the steps', () => {
    // Every character percent-encoded, so that the URL layer cannot be skipped.
    const percent = (s: string) => s.replace(/./g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    const body = `d=${percent(b64(JSON.stringify({ user: { em: lower } })))}`;
    const found = scan(post(body, 'application/x-www-form-urlencoded'), [email]);
    expect(found).toHaveLength(1);
    const f = found[0]!;
    expect(f.chain.map((s) => s.layer)).toEqual(['url', 'base64', 'json']);
    expect(f.partKey).toBe('d');
    // The raw span is the outermost encoded token, in the whole body.
    expect([f.rawStart, f.rawEnd]).toEqual([2, body.length]);
    expect(f.chain[0]!.from).toEqual([f.rawStart, f.rawEnd]);
    expect(f.chain.at(-1)!.to.slice(f.decodedStart, f.decodedEnd)).toBe(lower);
  });

  it('does not find a value under four layers', () => {
    // The declared blind spot of the catalogue: base64, hex, base64, hex.
    const hex = (s: string) => Buffer.from(s).toString('hex');
    expect(types(post(hex(b64(hex(b64(name.value))))), [name])).toEqual([]);
    expect(types(post(hex(b64(hex(name.value)))), [name])).toEqual(['name']);
  });

  it('says a value was inside JSON, even where it could be read without parsing', () => {
    const body = JSON.stringify({ em: lower });
    const found = scan(post(body, 'application/json'), [email]);
    expect(found).toMatchObject([{ chain: [{ layer: 'json' }], decodedStart: 0 }]);
    expect(body.slice(found[0]!.rawStart, found[0]!.rawEnd)).toBe(lower);
  });

  it('gives one finding per copy when escapes move the offsets inside a JSON string', () => {
    const body = `{"m":"${'\\u0040'.repeat(12)} ${lower} ${lower}"}`;
    expect(scan(post(body), [email])).toHaveLength(2);
  });

  it('reads plus as a space in a query and a form body, not in a path', () => {
    const q = 'n=Quorvalen+Tessbrook';
    expect(scan(request({ url: `http://a.localhost/p?${q}` }), [name])).toMatchObject([
      { transform: 'typed(name)', chain: [{ layer: 'form' }] },
    ]);
    expect(scan(post(q, 'application/x-www-form-urlencoded; charset=UTF-8'), [name])).toHaveLength(
      1,
    );
    const inPath = scan(request({ url: 'http://a.localhost/Quorvalen+Tessbrook' }), [name]);
    expect(inPath.map((f) => f.transform)).not.toContain('typed(name)');
  });

  it('reads a JSON body sent with a form content type as JSON', () => {
    const body = '{"q":"a&b","em":"canary.x7q2\\u0040example.test"}';
    expect(scan(post(body, 'application/x-www-form-urlencoded'), [email])).toMatchObject([
      { transform: 'trim+lowercase(email)', chain: [{ layer: 'json' }] },
    ]);
  });

  it('prefers the full email over the local part around a JSON escape', () => {
    const body = '{"em":"canary.x7q2\\u0040example.test"}';
    const found = scan(post(body, 'application/json'), [email]);
    expect(found).toMatchObject([{ transform: 'trim+lowercase(email)' }]);
    expect(body.slice(found[0]!.rawStart, found[0]!.rawEnd)).toBe('canary.x7q2\\u0040example.test');
  });

  it('labels an E.164 phone as E.164 when it is URL-encoded', () => {
    expect(scan(post('p=%2B14035550142'), [phone])).toMatchObject([{ transform: 'e164(phone)' }]);
  });
});

describe('one finding per occurrence', () => {
  it('gives two findings for two canary types in one body', () => {
    expect(types(post(`${lower} ${phone.value}`))).toEqual(['email', 'phone']);
  });

  it('gives two findings for the same canary twice, at different offsets', () => {
    const found = scan(post(`a=${lower}&b=${lower}`), [email]);
    expect(found.map((f) => f.rawStart)).toEqual([2, lower.length + 5]);
  });

  it('gives two findings for the same canary twice inside one encoded token', () => {
    const found = scan(post(b64(JSON.stringify({ a: lower, b: lower }))), [email]);
    expect(found).toHaveLength(2);
    expect(found[0]!.rawStart).toBe(found[1]!.rawStart);
    // Each sits in its own JSON string, so the step that reads that string differs.
    expect(found[0]!.chain.at(-1)!.from).not.toEqual(found[1]!.chain.at(-1)!.from);
  });

  it('gives one finding for a value reached by several routes', () => {
    const url = 'http://a.localhost/p?u=' + encodeURIComponent(`k=1;em=${lower}`);
    expect(scan(request({ url }), [email])).toHaveLength(1);
    expect(scan(post('em=canary.x7q2%40example.test'), [email])).toHaveLength(1);
    expect(scan(post(sha256(lower).toUpperCase()), [email])).toHaveLength(1);
  });

  it('gives one finding for a full name, and one per part when they are apart', () => {
    expect(scan(post('Quorvalen Tessbrook'), [name])).toMatchObject([{ transform: 'typed(name)' }]);
    expect(types(post('{"fn":"quorvalen","ln":"tessbrook"}'), [name])).toEqual(['name', 'name']);
  });

  it('returns the same findings in the same order every time', () => {
    const headers = { b: lower, a: phone.value };
    const req = request({ headers, bodyText: `${postal.value} ${lower}` });
    const first = scan(req, all);
    expect(first.map((f) => f.partKey)).toEqual(['a', 'b', '', '']);
    expect(scan({ ...req, headers: { a: phone.value, b: lower } }, all)).toEqual(first);
  });
});

describe('multipart bodies', () => {
  const body = [
    '--XbX',
    'Content-Disposition: form-data; name="note"',
    '',
    '{"em":"canary.x7q2\\u0040example.test"}',
    '--XbX',
    'Content-Disposition: form-data; name="f"; filename="t2p1j9.txt"',
    'Content-Type: text/plain',
    '',
    b64(phone.value),
    '--XbX--',
    '',
  ].join('\r\n');

  it('scans each part on its own, with the field name and offsets into the whole body', () => {
    const found = scan(post(body, 'multipart/form-data; boundary=XbX'), all);
    expect(found.map((f) => [f.partKey, f.canaryType])).toEqual([
      ['note', 'email'],
      ['f', 'postal'],
      ['f', 'phone'],
    ]);
    const [em, , ph] = found;
    expect(body.slice(em!.rawStart, em!.rawEnd)).toBe('canary.x7q2\\u0040example.test');
    expect(body.slice(ph!.rawStart, ph!.rawEnd)).toBe(b64(phone.value));
  });

  it('reads a quoted boundary and a body cut off before the closing line', () => {
    const cut = body.slice(0, body.indexOf('\r\n--XbX--'));
    expect(types(post(cut, 'multipart/form-data; boundary="XbX"'))).toContain('phone');
  });
});

describe('body bytes', () => {
  it('searches bytes that are not UTF-8', () => {
    const bodyBytes = new Uint8Array([0xff, 0x00, 0xc3, ...utf8.encode(lower), 0xfe]);
    expect(types(request({ bodyBytes }), [email])).toEqual(['email']);
  });

  it('scans bodyBytes in preference to bodyText', () => {
    expect(types(request({ bodyBytes: utf8.encode('nothing'), bodyText: lower }))).toEqual([]);
  });

  const padded = (length: number, tail: string) => 'x '.repeat(length).slice(0, length) + tail;

  it('flags an oversize body and does not report a value past the cap', () => {
    const text = padded(MAX_BODY_BYTES, ` ${lower}`);
    for (const req of [post(text), request({ bodyBytes: utf8.encode(text) })]) {
      expect(isTruncated(req)).toBe(true);
      expect(scan(req, [email])).toEqual([]);
    }
  });

  it('finds a value within the cap of an oversize body and marks it truncated', () => {
    const text = lower + padded(MAX_BODY_BYTES, ' end of it');
    for (const req of [post(text), request({ bodyBytes: utf8.encode(text) })]) {
      expect(scan(req, [email])).toMatchObject([{ truncated: true, rawStart: 0 }]);
    }
  });

  it('counts bytes, not characters, against the cap', () => {
    expect(isTruncated(post('é'.repeat(MAX_BODY_BYTES / 2)))).toBe(false);
    expect(isTruncated(post('é'.repeat(MAX_BODY_BYTES / 2 + 1)))).toBe(true);
    expect(isTruncated(request())).toBe(false);
  });

  it('marks only body findings truncated', () => {
    const req = request({ headers: { x: lower }, bodyText: padded(MAX_BODY_BYTES, 'yy') });
    expect(scan(req, [email])).toMatchObject([{ part: 'header', truncated: false }]);
  });
});

describe('partText', () => {
  it('returns the string that the raw spans of each part index into', () => {
    const req = request({
      url: `http://a.localhost/u/${lower}?a=1&em=${lower}`,
      headers: { 'X-User': `id ${lower}`, Cookie: `em=${lower}` },
      bodyBytes: utf8.encode(`to ${lower}`),
    });
    const found = scan(req, [email]);
    expect(found).toHaveLength(5);
    for (const f of found) {
      expect(partText(req, f.part, f.partKey).slice(f.rawStart, f.rawEnd)).toBe(lower);
    }
  });
});

describe('copies behind encodings', () => {
  const url = encodeURIComponent(lower);
  const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex');

  it.each([
    ['URL-encoded strings in base64 JSON', b64(JSON.stringify([url, url]))],
    ['base64 strings in base64 JSON', b64(JSON.stringify([b64(lower), b64(lower)]))],
    [
      'a plain and a base64 value in one JSON string',
      JSON.stringify({ m: `${lower} ${b64(lower)}` }),
    ],
    ['a plain and a base64 string in hex JSON', hex(JSON.stringify([lower, b64(lower)]))],
  ])('reports both copies: %s', (_, body) => {
    expect(types(post(body), [email])).toEqual(['email', 'email']);
  });

  it('reports a plain and a URL-encoded copy in one path segment, each as the full email', () => {
    const found = scan(request({ url: `http://a.localhost/a/${lower}/b/${url}` }), [email]);
    expect(found.map((f) => f.transform)).toEqual([
      'trim+lowercase(email)',
      'trim+lowercase(email)',
    ]);
  });

  it('reports both copies after multi-byte text in URL-encoded base64 JSON', () => {
    const d = encodeURIComponent(b64(JSON.stringify([lower, '¿?é', lower])));
    const found = scan(request({ url: `http://a.localhost/p?d=${d}` }), [email]);
    expect(found).toHaveLength(2);
  });

  it('gives one finding for one value behind a path or two URL layers', () => {
    const token = Buffer.from(lower).toString('base64url');
    expect(scan(request({ url: `http://a.localhost/v1/${token}` }), [email])).toHaveLength(1);
    const twice = encodeURIComponent(encodeURIComponent(b64(`em=${lower}`)));
    expect(scan(post(twice), [email])).toHaveLength(1);
  });
});

describe('path segments', () => {
  const at = (path: string) => request({ url: `http://h.localhost${path}` });

  // Base64 with a `/` or a `+` in it: in the whole path, the run would begin at an earlier slash.
  it.each([
    ['%2F in the token', 'Zoë Tessbrook', encodeURIComponent],
    ['%2B in the token', 'Zo~ Tessbrook', encodeURIComponent],
    ['a bare + in the token', 'Zo~ Tessbrook', (s: string) => s],
  ])('finds base64 in a path segment: %s', (_, value, send) => {
    const canary: Canary = { type: 'name', value };
    const token = send(b64(value));
    const req = at(`/t/${token}/end`);
    const found = scan(req, [canary]);
    expect(found).toMatchObject([{ part: 'path', partKey: '', transform: 'typed(name)' }]);
    const { rawStart, rawEnd, chain } = found[0]!;
    expect(partText(req, 'path', '').slice(rawStart, rawEnd)).toBe(token);
    expect(chain[0]!.from).toEqual([rawStart, rawEnd]);
  });

  it.each([
    ['plain', lower],
    ['URL-encoded', encodeURIComponent(lower)],
    ['hashed', sha256(lower)],
    ['base64', b64(lower)],
  ])('reports a %s value in a path once, with its span', (_, sent) => {
    const req = at(`/u/${sent}/x`);
    const found = scan(req, [email]);
    expect(found).toHaveLength(1);
    expect(partText(req, 'path', '').slice(found[0]!.rawStart, found[0]!.rawEnd)).toBe(sent);
  });

  it('still finds a base64 digest whose own slash was left unencoded', () => {
    const value = 'canary.0@example.test';
    const digest = createHash('sha256').update(value).digest('base64');
    expect(digest).toContain('/');
    const req = at(`/h/${digest}`);
    const found = scan(req, [{ type: 'email', value }]);
    expect(found).toMatchObject([{ transform: 'sha256(typed(email)) base64', chain: [] }]);
    expect(partText(req, 'path', '').slice(found[0]!.rawStart, found[0]!.rawEnd)).toBe(digest);
  });
});

describe('the needle cache', () => {
  const req = post(`${lower} ${name.value}`);
  const found = (canaries: Canary[]) => scan(req, canaries).map((f) => f.canaryType);

  it('gives each list its own findings, and a changed value its own index', () => {
    expect(found([email])).toEqual(['email']);
    expect(found([name])).toEqual(['name']);
    expect(found([email])).toEqual(['email']);
    const changing: Canary = { ...email };
    expect(found([changing])).toEqual(['email']);
    changing.value = 'Other.Person@Example.Test';
    expect(found([changing])).toEqual([]);
    changing.value = email.value;
    expect(found([changing])).toEqual(['email']);
  });
});

describe('merging', () => {
  it('is per data type: a name inside an email is reported as well', () => {
    const canaries: Canary[] = [{ type: 'email', value: 'quorvalen.tessbrook@example.test' }, name];
    expect(types(post('quorvalen.tessbrook@example.test'), canaries)).toEqual([
      'email',
      'name',
      'name',
    ]);
  });
});

describe('large bodies', () => {
  const list = JSON.stringify(Array.from({ length: 8000 }, () => ({ em: lower })));

  it.each([
    ['JSON stringified inside JSON', post(JSON.stringify({ data: list }), 'application/json')],
    [
      'URL-encoded JSON in a form value',
      post(`d=${encodeURIComponent(list)}`, 'application/x-www-form-urlencoded'),
    ],
    ['base64 of a large JSON array', post(b64(list))],
  ])(
    'builds each offset map once: %s',
    (_, req) => {
      const started = performance.now();
      expect(scan(req, [email])).toHaveLength(8000);
      // Rebuilding the outer map for every inner string takes far longer than this.
      expect(performance.now() - started).toBeLessThan(10_000);
    },
    120_000,
  );

  it('maps offsets through a long JSON string in one pass', () => {
    const m = `\\u0041${lower} `.repeat(10_000);
    const started = performance.now();
    expect(scan(post(`{"m":"${m}"}`), [email])).toHaveLength(10_000);
    // Quadratic mapping takes most of a minute here; one pass takes well under a second.
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 120_000);
});

describe('repeated header names', () => {
  it('scans every value of a name that differs only in case', () => {
    const req = request({
      headers: { 'X-A': 'nothing', 'x-a': lower, Cookie: 'a=1', cookie: `em=${lower}` },
    });
    const found = scan(req, [email]);
    expect(found.map((f) => [f.part, f.partKey])).toEqual([
      ['header', 'x-a'],
      ['cookie', 'em'],
    ]);
    for (const f of found) {
      expect(partText(req, f.part, f.partKey).slice(f.rawStart, f.rawEnd)).toBe(lower);
    }
  });
});
