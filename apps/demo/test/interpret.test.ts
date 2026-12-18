import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import LZString from 'lz-string';
import { scan, type Canary, type RequestRecord } from '@canary-leak-gate/core';
import type { CatalogueEntry } from '../../../scripts/validate-catalogue';
import { loadCatalogue } from '../src/catalogue';
import { interpret, InterpretError, type OutboundRequest } from '../src/interpret';

const CANARIES: Canary[] = [
  { type: 'email', value: 'Canary.X7Q2@Example.Test' },
  { type: 'phone', value: '(403) 555-0142' },
  { type: 'sin', value: '046 454 286' },
  { type: 'postal', value: 'T2P 1J9' },
  { type: 'name', value: 'Quorvalen Tessbrook' },
];

const TRANSPORTS = ['sendBeacon', 'fetch', 'fetchKeepalive', 'xhr', 'image'] as const;
const BODY_TYPES = [
  'string',
  'blob',
  'file',
  'arraybuffer',
  'formdata',
  'urlsearchparams',
  'none',
] as const;

/** A synthetic entry; defaults to a query leak of the typed email on the ad pixel host. */
function entry(over: Partial<CatalogueEntry> = {}): CatalogueEntry {
  return {
    id: 'synthetic',
    kind: 'leak',
    category: 'plain',
    vendor: 'adpixel',
    dataType: 'email',
    transport: 'image',
    bodyType: 'none',
    part: 'query',
    partKey: 'q',
    transform: [],
    expected: 'finding',
    expectedHost: 'pixel.adco.localhost',
    source: 'invented',
    ...over,
  };
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const text = (r: OutboundRequest) =>
  typeof r.body === 'string' ? r.body : new TextDecoder().decode(r.body);

describe('interpret: transforms as data', () => {
  it('applies sha256 then urlencode as data', () => {
    const r = interpret(
      entry({
        transform: [
          { op: 'trim' },
          { op: 'lowercase' },
          { op: 'sha256', args: { render: 'base64' } },
          { op: 'url_encode' },
        ],
      }),
      [{ type: 'email', value: '  ABC ' }],
    );
    const digest = createHash('sha256').update('abc').digest('base64');
    expect(digest).toContain('/'); // the vector must exercise the encoder
    // url_encode runs as a transform, then the query value is encoded once more on placement
    const once = encodeURIComponent(digest);
    expect(r.path).toBe(`/tr?q=${encodeURIComponent(once)}`);
    expect(r.host).toBe('pixel.adco.localhost');
  });

  it('renders every digest and rendering as the schema says', () => {
    const v = (render: string, padding?: boolean, op = 'sha256') =>
      interpret(
        entry({
          part: 'body',
          partKey: '',
          bodyType: 'string',
          transport: 'fetch',
          transform: [{ op, args: padding === undefined ? { render } : { render, padding } }],
        }),
        [{ type: 'email', value: 'abc' }],
      ).body;
    const d = createHash('sha256').update('abc').digest();
    expect(v('hex')).toBe(d.toString('hex'));
    expect(v('hex_upper')).toBe(d.toString('hex').toUpperCase());
    expect(v('base64')).toBe(d.toString('base64'));
    expect(v('base64', false)).toBe(d.toString('base64').replace(/=+$/, ''));
    expect(v('base64url')).toBe(d.toString('base64').replaceAll('+', '-').replaceAll('/', '_'));
    expect(v('base64url', false)).toBe(d.toString('base64url'));
    expect(v('hex', undefined, 'md5')).toBe(createHash('md5').update('abc').digest('hex'));
    expect(v('hex', undefined, 'sha1')).toBe(createHash('sha1').update('abc').digest('hex'));
    expect(v('hex', undefined, 'sha512')).toBe(createHash('sha512').update('abc').digest('hex'));
  });

  it('runs the text operations on the typed value', () => {
    const run = (dataType: CatalogueEntry['dataType'], ...transform: CatalogueEntry['transform']) =>
      interpret(
        entry({ dataType, part: 'body', partKey: '', bodyType: 'string', transform }),
        CANARIES,
      ).body;
    expect(run('email', { op: 'lowercase' })).toBe('canary.x7q2@example.test');
    expect(run('email', { op: 'local_part' })).toBe('Canary.X7Q2');
    expect(run('phone', { op: 'digits_only' })).toBe('4035550142');
    expect(run('phone', { op: 'remove_punctuation' })).toBe('403 5550142');
    expect(run('postal', { op: 'remove_spaces' })).toBe('T2P1J9');
    expect(
      run('sin', { op: 'digits_only' }, { op: 'group', args: { sizes: [4, 5], separator: '.' } }),
    ).toBe('0464.54286');
    expect(run('name', { op: 'name_part', args: { part: 'first' } })).toBe('Quorvalen');
    expect(run('name', { op: 'name_part', args: { part: 'last' } })).toBe('Tessbrook');
    expect(run('name', { op: 'name_part', args: { part: 'full' } })).toBe('Quorvalen Tessbrook');
    expect(run('name', { op: 'name_part', args: { part: 'joined' } })).toBe('QuorvalenTessbrook');
    expect(run('postal', { op: 'slice', args: { start: 0, end: 3 } })).toBe('T2P');
    expect(
      run('email', { op: 'prefix', args: { text: '<' } }, { op: 'suffix', args: { text: '>' } }),
    ).toBe('<Canary.X7Q2@Example.Test>');
    expect(run('sin', { op: 'digits_only' }, { op: 'replace_digit', args: { index: 4 } })).toBe(
      '046464286',
    );
    expect(run('email', { op: 'redact' })).toBe('[redacted]');
    expect(run('email', { op: 'hex' })).toBe(Buffer.from(CANARIES[0]!.value).toString('hex'));
    expect(run('email', { op: 'hex', args: { uppercase: true } })).toBe(
      Buffer.from(CANARIES[0]!.value).toString('hex').toUpperCase(),
    );
  });

  it('encodes base64 in the four alphabets and paddings', () => {
    const run = (args?: Record<string, unknown>) =>
      interpret(
        entry({
          part: 'body',
          partKey: '',
          bodyType: 'string',
          transform: [{ op: 'base64', ...(args ? { args } : {}) }],
        }),
        [{ type: 'email', value: 'a>?b' }],
      ).body;
    expect(run()).toBe('YT4/Yg==');
    expect(run({ url_safe: true })).toBe('YT4_Yg==');
    expect(run({ url_safe: true, padding: false })).toBe('YT4_Yg');
    expect(run({ padding: false })).toBe('YT4/Yg');
  });

  it('url_encode writes %20 by default and + when asked', () => {
    const run = (args?: Record<string, unknown>) =>
      interpret(
        entry({
          part: 'body',
          partKey: '',
          bodyType: 'string',
          dataType: 'name',
          transform: [{ op: 'url_encode', ...(args ? { args } : {}) }],
        }),
        CANARIES,
      ).body;
    expect(run()).toBe('Quorvalen%20Tessbrook');
    expect(run({ plus_for_space: true })).toBe('Quorvalen+Tessbrook');
  });

  it('makes decoys that share no character position with the typed value', () => {
    const run = (dataType: CatalogueEntry['dataType']) =>
      interpret(
        entry({
          dataType,
          part: 'body',
          partKey: '',
          bodyType: 'string',
          transform: [{ op: 'decoy' }],
        }),
        CANARIES,
      ).body as string;
    const email = run('email');
    expect(email.endsWith('@Example.Test')).toBe(true);
    expect(email).not.toBe(CANARIES[0]!.value);
    expect(email.split('@')[0]).not.toBe(CANARIES[0]!.value.split('@')[0]);
    for (const t of ['phone', 'sin', 'postal', 'name'] as const) {
      const typed = CANARIES.find((c) => c.type === t)!.value;
      const decoy = run(t);
      expect(decoy).toHaveLength(typed.length);
      for (let i = 0; i < typed.length; i++) {
        if (/[A-Za-z0-9]/.test(typed[i]!)) expect(decoy[i]).not.toBe(typed[i]);
        else expect(decoy[i]).toBe(typed[i]);
      }
    }
  });

  it('random is deterministic per entry and never holds the canary', () => {
    const e = entry({
      id: 'rnd',
      part: 'body',
      partKey: '',
      bodyType: 'string',
      transform: [{ op: 'random', args: { alphabet: 'hex', length: 64 } }],
    });
    const a = interpret(e, CANARIES).body as string;
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(interpret(e, CANARIES).body).toBe(a);
    expect(interpret({ ...e, id: 'rnd2' }, CANARIES).body).not.toBe(a);
    const letters = interpret(
      { ...e, transform: [{ op: 'random', args: { alphabet: 'letters', length: 48 } }] },
      CANARIES,
    ).body as string;
    expect(letters).toMatch(/^[a-z]{48}$/);
  });

  it('puts the value at a json path with extra fields beside the leaf', () => {
    const r = interpret(
      entry({
        part: 'body',
        partKey: '',
        bodyType: 'string',
        transform: [
          { op: 'lowercase' },
          { op: 'json', args: { path: 'a.b.c', extra: { k: 1, s: 'x' } } },
        ],
      }),
      CANARIES,
    );
    expect(JSON.parse(r.body as string)).toEqual({
      a: { b: { c: 'canary.x7q2@example.test', k: 1, s: 'x' } },
    });
    const single = interpret(
      entry({
        part: 'body',
        partKey: '',
        bodyType: 'string',
        transform: [{ op: 'json', args: { path: 'uid', extra: { v: 2 } } }],
      }),
      CANARIES,
    );
    expect(JSON.parse(single.body as string)).toEqual({ uid: CANARIES[0]!.value, v: 2 });
    expect(r.headers['content-type']).toBe('application/json');
  });

  it('does not let a json path write to the prototype', () => {
    const r = interpret(
      entry({
        part: 'body',
        partKey: '',
        bodyType: 'string',
        transform: [{ op: 'json', args: { path: '__proto__.polluted' } }],
      }),
      CANARIES,
    );
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(r.body).toContain('polluted');
  });

  it('re-escapes json: solidus and unicode', () => {
    const run = (style: string, value: string) =>
      interpret(
        entry({
          part: 'body',
          partKey: '',
          bodyType: 'string',
          transform: [
            { op: 'json', args: { path: 'v' } },
            { op: 'json_escape', args: { style } },
          ],
        }),
        [{ type: 'email', value }],
      ).body as string;
    expect(run('unicode', 'a@b.test')).toBe('{"v":"a\\u0040b.test"}');
    expect(run('solidus', 'a/b')).toBe('{"v":"a\\/b"}');
  });

  it('wraps a chat completion with the value in one message', () => {
    const r = interpret(
      entry({
        vendor: 'aichat',
        expectedHost: 'chat.helpbot.localhost',
        part: 'body',
        partKey: '',
        bodyType: 'string',
        transport: 'fetch',
        transform: [
          { op: 'prefix', args: { text: 'Hi ' } },
          { op: 'chat', args: { role: 'user' } },
        ],
      }),
      CANARIES,
    );
    const body = JSON.parse(r.body as string) as {
      model: string;
      messages: { role: string; content: string }[];
    };
    expect(body.messages).toEqual([{ role: 'user', content: 'Hi Canary.X7Q2@Example.Test' }]);
    expect(typeof body.model).toBe('string');
  });

  it('gzip gives bytes, lzstring and mime wrap give text', () => {
    const gz = interpret(
      entry({
        part: 'body',
        partKey: '',
        bodyType: 'blob',
        transport: 'fetch',
        transform: [{ op: 'json', args: { path: 'v' } }, { op: 'gzip' }],
      }),
      CANARIES,
    );
    expect(gz.body).toBeInstanceOf(Uint8Array);
    expect(gunzipSync(gz.body as Uint8Array).toString()).toBe(
      JSON.stringify({ v: CANARIES[0]!.value }),
    );
    const lz = interpret(
      entry({ part: 'body', partKey: '', bodyType: 'string', transform: [{ op: 'lzstring' }] }),
      CANARIES,
    );
    expect(LZString.decompressFromBase64(lz.body as string)).toBe(CANARIES[0]!.value);
    const mime = interpret(
      entry({
        part: 'body',
        partKey: '',
        bodyType: 'string',
        transform: [
          { op: 'prefix', args: { text: 'x'.repeat(200) } },
          { op: 'base64' },
          { op: 'mime_linebreaks' },
        ],
      }),
      CANARIES,
    );
    const lines = (mime.body as string).split('\r\n');
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines.slice(0, -1)) expect(l).toHaveLength(76);
    expect(lines.at(-1)!.length).toBeLessThanOrEqual(76);
  });

  it('refuses a text operation after gzip, a bad group and a missing canary', () => {
    const bad = (transform: CatalogueEntry['transform'], canaries = CANARIES) =>
      interpret(entry({ part: 'body', partKey: '', bodyType: 'string', transform }), canaries);
    expect(() => bad([{ op: 'gzip' }, { op: 'lowercase' }])).toThrow(InterpretError);
    expect(() => bad([{ op: 'group', args: { sizes: [2, 2], separator: '-' } }])).toThrow(
      InterpretError,
    );
    expect(() => bad([{ op: 'nonsense' }])).toThrow(InterpretError);
    expect(() => bad([], [])).toThrow(InterpretError);
  });
});

describe('interpret: placement', () => {
  it('percent-encodes a query value on placement and keeps the key standard-encoded', () => {
    const r = interpret(entry({ partKey: 'ud[em]', transform: [{ op: 'lowercase' }] }), CANARIES);
    expect(r.path).toBe('/tr?ud%5Bem%5D=canary.x7q2%40example.test');
    expect(r.method).toBe('GET');
  });

  it('places a path value per segment, so a double url_encode becomes exactly three layers', () => {
    const r = interpret(
      entry({
        vendor: 'errorreporter',
        expectedHost: 'errors.bugtrail.localhost',
        dataType: 'sin',
        part: 'path',
        partKey: '',
        transform: [{ op: 'url_encode' }, { op: 'url_encode' }],
      }),
      CANARIES,
    );
    const two = encodeURIComponent(encodeURIComponent('046 454 286'));
    expect(r.path).toBe(`/api/store/${encodeURIComponent(two)}`);
    const slashed = interpret(
      entry({
        part: 'path',
        partKey: '',
        dataType: 'postal',
        transform: [{ op: 'remove_spaces' }, { op: 'prefix', args: { text: 'geo/lookup/' } }],
      }),
      CANARIES,
    );
    expect(slashed.path).toBe('/tr/geo/lookup/T2P1J9');
  });

  it('sets a header value as given', () => {
    const r = interpret(
      entry({
        transport: 'xhr',
        part: 'header',
        partKey: 'X-Bugtrail-User',
        transform: [{ op: 'base64' }],
      }),
      CANARIES,
    );
    expect(r.headers['X-Bugtrail-User']).toBe(Buffer.from(CANARIES[0]!.value).toString('base64'));
    expect(r.body).toBeUndefined();
  });

  it('keeps a Referer value whole for the page to realise', () => {
    const r = interpret(
      entry({
        vendor: 'sessionreplay',
        expectedHost: 'replay.sessioncam.localhost',
        transport: 'fetch',
        part: 'header',
        partKey: 'referer',
        transform: [
          { op: 'url_encode' },
          { op: 'prefix', args: { text: 'http://app.prequal.localhost/apply/step-2?email=' } },
        ],
      }),
      CANARIES,
    );
    expect(r.headers['referer']).toBe(
      `http://app.prequal.localhost/apply/step-2?email=${encodeURIComponent(CANARIES[0]!.value)}`,
    );
  });

  it('refuses a header name no page script can set', () => {
    for (const name of [
      'Cookie',
      'origin',
      'Host',
      'User-Agent',
      'Content-Length',
      'Sec-Fetch-Mode',
    ])
      expect(() => interpret(entry({ part: 'header', partKey: name }), CANARIES), name).toThrow(
        /cannot set this header/,
      );
    expect(() =>
      interpret(entry({ part: 'header', partKey: 'X-Bugtrail-User' }), CANARIES),
    ).not.toThrow();
  });

  it('refuses a cookie, which no script can set for another host', () => {
    expect(() => interpret(entry({ part: 'cookie', partKey: '_mt_uid' }), CANARIES)).toThrow(
      /cookie/,
    );
  });

  it('chooses the method from the transport and body', () => {
    const m = (transport: CatalogueEntry['transport'], bodyType: CatalogueEntry['bodyType']) =>
      interpret(
        entry({
          transport,
          bodyType,
          part: bodyType === 'none' ? 'query' : 'body',
          partKey: bodyType === 'none' ? 'q' : bodyType === 'formdata' ? 'f' : '',
          transform:
            bodyType === 'urlsearchparams' ? [{ op: 'form_field', args: { key: 'k' } }] : [],
        }),
        CANARIES,
      ).method;
    expect(m('sendBeacon', 'none')).toBe('POST');
    expect(m('sendBeacon', 'string')).toBe('POST');
    expect(m('fetch', 'none')).toBe('GET');
    expect(m('xhr', 'none')).toBe('GET');
    expect(m('image', 'none')).toBe('GET');
    expect(m('fetch', 'blob')).toBe('POST');
    expect(m('xhr', 'urlsearchparams')).toBe('POST');
  });

  it('sends a form_field pair as is: a string body gets the form content type, a urlsearchparams body does not set one', () => {
    const base = {
      part: 'body' as const,
      transform: [{ op: 'form_field', args: { key: 'full name' } }],
      dataType: 'name' as const,
    };
    const str = interpret(entry({ ...base, partKey: 'full name', bodyType: 'string' }), CANARIES);
    expect(str.body).toBe('full+name=Quorvalen+Tessbrook');
    expect(str.headers['content-type']).toBe('application/x-www-form-urlencoded');
    const usp = interpret(
      entry({ ...base, partKey: 'full name', bodyType: 'urlsearchparams', transport: 'fetch' }),
      CANARIES,
    );
    expect(usp.body).toBe('full+name=Quorvalen+Tessbrook');
    expect(usp.headers['content-type']).toBeUndefined();
    // the value survives the browser's own URLSearchParams round trip
    const odd = interpret(
      entry({
        ...base,
        partKey: 'k',
        bodyType: 'urlsearchparams',
        transport: 'fetch',
        transform: [{ op: 'form_field', args: { key: 'k' } }],
      }),
      [{ type: 'name', value: "a~b!c'd(e)f" }],
    );
    expect(new URLSearchParams(odd.body as string).toString()).toBe(odd.body);
  });

  it('keeps a formdata value and its field name apart', () => {
    const r = interpret(
      entry({
        transport: 'xhr',
        bodyType: 'formdata',
        part: 'body',
        partKey: 'ph',
        dataType: 'phone',
        transform: [{ op: 'digits_only' }],
      }),
      CANARIES,
    );
    expect(r.body).toBe('4035550142');
    expect(r.formField).toBe('ph');
    expect(r.headers['content-type']).toBeUndefined();
  });

  it('picks content types: json, text, bytes', () => {
    const ct = (bodyType: CatalogueEntry['bodyType'], transform: CatalogueEntry['transform']) =>
      interpret(
        entry({ transport: 'fetch', part: 'body', partKey: '', bodyType, transform }),
        CANARIES,
      ).headers['content-type'];
    expect(ct('string', [])).toBe('text/plain;charset=UTF-8');
    expect(ct('blob', [{ op: 'json', args: { path: 'a' } }])).toBe('application/json');
    expect(ct('arraybuffer', [{ op: 'gzip' }])).toBe('application/octet-stream');
  });
});

describe('interpret: schema coverage', () => {
  it('supports every transport and bodyType in the schema', () => {
    for (const transport of TRANSPORTS) {
      for (const bodyType of BODY_TYPES) {
        const hasBody = bodyType !== 'none';
        const e = entry({
          transport,
          bodyType,
          part: hasBody ? 'body' : 'query',
          partKey: bodyType === 'formdata' ? 'f' : hasBody ? '' : 'q',
          transform:
            bodyType === 'urlsearchparams' ? [{ op: 'form_field', args: { key: 'k' } }] : [],
        });
        const r = interpret(e, CANARIES);
        expect(r.transport).toBe(transport);
        expect(r.bodyType).toBe(bodyType);
        expect(r.body !== undefined).toBe(hasBody);
      }
    }
  });

  it('interprets every committed entry except the cookie one', () => {
    const entries = loadCatalogue();
    expect(entries.length).toBeGreaterThan(50);
    const failures: string[] = [];
    for (const e of entries) {
      try {
        interpret(e, CANARIES);
      } catch (err) {
        failures.push(`${e.id}: ${(err as Error).message}`);
      }
    }
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^unrealisable-cookie-email: .*cookie/);
  });

  it('a control entry produces a request with no canary bytes', () => {
    const controls = loadCatalogue().filter(
      (e) => e.kind === 'control' && e.vendor !== 'firstparty',
    );
    expect(controls.length).toBeGreaterThanOrEqual(8);
    for (const e of controls) {
      const r = interpret(e, CANARIES);
      const bytes =
        typeof r.body === 'string' ? new TextEncoder().encode(r.body) : (r.body ?? undefined);
      const rec: RequestRecord = {
        id: e.id,
        host: r.host,
        method: r.method,
        url: `http://${r.host}${r.path}`,
        headers: r.headers,
        ...(bytes ? { bodyBytes: bytes } : {}),
        initiator: 'other',
      };
      expect(scan(rec, CANARIES), e.id).toEqual([]);
    }
  });

  it('a first-party control carries the canary to the first-party host only', () => {
    const fp = loadCatalogue().filter((e) => e.vendor === 'firstparty');
    expect(fp.length).toBeGreaterThanOrEqual(4);
    for (const e of fp) expect(interpret(e, CANARIES).host).toBe('api.prequal.localhost');
  });

  it('the server-forward leak goes to the first party with its target in the path', () => {
    const e = loadCatalogue().find((x) => x.via === 'serverForward')!;
    const r = interpret(e, CANARIES);
    expect(r.host).toBe('api.prequal.localhost');
    expect(r.path).toBe(`/api/relay/${e.expectedHost}`);
    expect(r.via).toBe('serverForward');
    expect(text(r)).toContain(CANARIES[0]!.value.toLowerCase());
  });

  it('is deterministic for the same entry and canaries', () => {
    for (const e of loadCatalogue()) {
      if (e.part === 'cookie') continue;
      const a = interpret(e, CANARIES);
      const b = interpret(e, CANARIES);
      expect(sha256(JSON.stringify([a.path, a.headers, text(a)]))).toBe(
        sha256(JSON.stringify([b.path, b.headers, text(b)])),
      );
    }
  });
});
