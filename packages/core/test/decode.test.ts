import { describe, expect, it } from 'vitest';
import { decodeLayers } from '../src/decode';

const value = 'canary.x7q2@example.test';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

const layersFor = (input: string, needle: string, depth = 3, query = false) =>
  decodeLayers(input, depth, { query }).find((d) => d.text.includes(needle));

const names = (found: ReturnType<typeof layersFor>) => found?.chain.map((s) => s.layer);

describe('root', () => {
  it('returns the input itself first, with an empty chain', () => {
    expect(decodeLayers('abc', 3)[0]).toEqual({ text: 'abc', chain: [] });
  });
});

describe('url layer', () => {
  it('decodes %XX and records the raw span of the encoded token', () => {
    const input = 'x=1&em=canary.x7q2%40example.test&y=2';
    const found = layersFor(input, value)!;
    expect(names(found)).toEqual(['url']);
    const [from, to] = found.chain[0]!.from;
    expect(input.slice(from, to)).toBe('em=canary.x7q2%40example.test');
    expect(found.chain[0]!.to).toBe(found.text);
  });

  it('decodes double encoding', () => {
    expect(names(layersFor('/e/046%2520454%2520286', '046 454 286'))).toEqual(['url', 'url']);
  });

  it('decodes multi-byte characters and leaves a stray percent sign alone', () => {
    expect(layersFor('100%_Br%C3%A4nn%zz', '100%_Bränn%zz')).toBeDefined();
  });

  it('turns plus into a space only when the query flag is set', () => {
    const input = 'n=Quorvalen+Tessbrook';
    expect(names(layersFor(input, 'Quorvalen Tessbrook', 3, true))).toEqual(['form']);
    expect(layersFor(input, 'Quorvalen Tessbrook')).toBeUndefined();
    expect(layersFor('/a+b%40c', 'a+b@c')).toBeDefined();
  });

  it('calls a query value without a plus url, not form', () => {
    expect(names(layersFor('em=a%40b.test', 'a@b.test', 3, true))).toEqual(['url']);
  });

  it('does not apply the query flag to decoded inner text', () => {
    expect(layersFor(`q=${b64('first+last')}`, 'first last', 3, true)).toBeUndefined();
  });
});

describe('a query string carried inside other text', () => {
  const url = 'https://api.prequal.localhost/apply?postal=T2P+1J9';

  it('reads plus as a space after the ? of a URL, without the query flag', () => {
    const found = layersFor(url, 'T2P 1J9')!;
    expect(names(found)).toEqual(['form']);
    expect(found.chain[0]!.from).toEqual([0, url.length]);
  });

  it('does so for a percent-encoded page URL in a query parameter', () => {
    const input = `dl=${encodeURIComponent(url)}&v=1`;
    expect(names(layersFor(input, 'T2P 1J9', 3, true))).toEqual(['url', 'form']);
  });

  it('does so for a URL string in a JSON body', () => {
    expect(names(layersFor(JSON.stringify({ url }), 'T2P 1J9'))).toEqual(['json', 'form']);
    const phone = JSON.stringify({ url: 'https://x.localhost/?phone=%28403%29+555-0142' });
    expect(names(layersFor(phone, '(403) 555-0142'))).toEqual(['json', 'form']);
  });

  it.each(['v=1', 'a=1&b=2', 'a=1&&b=2'])('carries the rule past & after ?%s', (before) => {
    const later = `https://api.prequal.localhost/apply?${before}&postal=T2P+1J9`;
    expect(names(layersFor(later, 'T2P 1J9'))).toEqual(['form']);
    const input = `dl=${encodeURIComponent(later)}&x=1`;
    expect(names(layersFor(input, 'T2P 1J9', 3, true))).toEqual(['url', 'form']);
  });

  it.each([
    'see /x?a=1 then C++%40',
    'see /x?a=1&b=2 C++%40',
    'href="/x?a=1"&C++%40',
    '</x?a=1>&C++%40',
    '/x?a=1<&C++%40',
  ])('ends the query at any other separator: %s', (input) => {
    const texts = decodeLayers(input, 3).map((d) => d.text);
    expect(texts).toContain('C++@');
    expect(texts.some((t) => t.includes('C  '))).toBe(false);
  });

  it('keeps a plus before the ?', () => {
    const texts = decodeLayers('/a+b?x=%40', 3).map((d) => d.text);
    expect(texts).toContain('/a+b?x=@');
    expect(texts.some((t) => t.includes('a b'))).toBe(false);
  });
});

describe('base64 and hex layers', () => {
  it('decodes a URL-encoded base64 token', () => {
    const token = b64('??>>Quorvalen Tessbrook~~');
    const found = layersFor(`token=${encodeURIComponent(token)}`, 'Quorvalen Tessbrook');
    expect(encodeURIComponent(token)).toContain('%');
    expect(names(found)).toEqual(['url', 'base64']);
  });

  it('decodes base64url without padding', () => {
    const token = Buffer.from('??>>Quorvalen~~~').toString('base64url');
    expect(token).toMatch(/[-_]/);
    const whole = decodeLayers(token, 1).find((d) => d.text === '??>>Quorvalen~~~');
    expect(names(whole)).toEqual(['base64url']);
    expect(whole?.chain[0]?.from).toEqual([0, token.length]);
  });

  it.each(['', 'a', 'ab'])(
    'finds a value inside base64 of JSON at any offset (padding "%s")',
    (pad) => {
      const token = b64(JSON.stringify({ k: pad, em: value }));
      const found = layersFor(`e=${token}`, value);
      expect(found?.chain[0]?.layer).toBe('base64');
      const [from, to] = found!.chain[0]!.from;
      expect(`e=${token}`.slice(from, to)).toBe(token);
    },
  );

  it('keeps the bytes of a binary payload searchable', () => {
    const binary = Buffer.concat([
      Buffer.from([0, 1, 2, 0xff, 0xfe, 0x80, 0x90, 0x0a, 3, 4, 5, 6, 7, 8, 0xc3]),
      Buffer.from(value),
      Buffer.from([0, 0xff, 0x80, 1, 2, 3, 4, 5, 6, 7, 8, 0x9c, 0x9d, 0x9e, 0x9f, 0xf0]),
    ]).toString('base64');
    expect(names(layersFor(binary, value))).toEqual(['base64']);
  });

  it('does not recurse into bytes that are mostly unprintable', () => {
    const inner = b64(value);
    const binary = Buffer.concat([
      Buffer.alloc(200, 1),
      Buffer.from(` ${inner} `),
      Buffer.alloc(200, 2),
    ]).toString('base64');
    expect(layersFor(binary, inner)).toBeDefined();
    expect(layersFor(binary, value)).toBeUndefined();
  });

  it('decodes hex of either case', () => {
    const hex = Buffer.from(value).toString('hex');
    expect(layersFor(`h=${hex.toUpperCase()}`, value)?.chain[0]?.layer).toBe('hex');
    expect(layersFor(`h=${hex}`, value)).toBeDefined();
  });
});

describe('json layer', () => {
  it('resolves \\/ and \\u0040 when JSON is parsed', () => {
    const input = '{"u":"http:\\/\\/x.test","em":"canary.x7q2\\u0040example.test"}';
    const found = layersFor(input, value)!;
    expect(names(found)).toEqual(['json']);
    const [from, to] = found.chain[0]!.from;
    expect(input.slice(from, to)).toBe('canary.x7q2\\u0040example.test');
    expect(layersFor(input, 'http://x.test')).toBeDefined();
  });

  it('resolves escapes in keys and in nested JSON strings', () => {
    expect(layersFor('{"a\\u0040b":1}', 'a@b')).toBeDefined();
    const nested = JSON.stringify({ d: '{"em":"canary.x7q2\\u0040example.test"}' });
    expect(names(layersFor(nested, value))).toEqual(['json', 'json']);
  });

  it('parses JSON carried percent-encoded in a query value', () => {
    const input = encodeURIComponent('{"em":"canary.x7q2\\u0040example.test"}');
    expect(names(layersFor(input, value))).toEqual(['url', 'json']);
  });

  it('parses encoded JSON in one parameter of a whole query string', () => {
    const encoded = encodeURIComponent('{"em":"canary.x7q2\\u0040example.test"}');
    const found = layersFor(`ctx=${encoded}&v=1`, value, 3, true)!;
    expect(names(found)).toEqual(['url', 'json']);
    expect(found.chain[0]!.from).toEqual([4, 4 + encoded.length]);
  });

  it('parses encoded JSON in a form body field, with plus for spaces', () => {
    const json = '{"name": "Zo\\u00eb Tessbrook"}';
    const input = `payload=${encodeURIComponent(json).replaceAll('%20', '+')}`;
    expect(input).toContain('+');
    expect(names(layersFor(input, 'Zo\u00eb Tessbrook', 3, true))).toEqual(['form', 'json']);
  });

  it('parses encoded JSON in a cookie-shaped pair', () => {
    const encoded = encodeURIComponent('{"em":"canary.x7q2\\u0040example.test"}');
    const input = `a=1;ctx=${encoded}; b=2`;
    const found = layersFor(input, value)!;
    expect(names(found)).toEqual(['url', 'json']);
    const [from, to] = found.chain[0]!.from;
    expect(input.slice(from, to)).toBe(encoded);
  });

  it('counts JSON as a layer for tokens inside it', () => {
    const input = JSON.stringify({ d: b64(encodeURIComponent(value)) });
    expect(names(layersFor(input, value))).toEqual(['json', 'base64', 'url']);
  });

  it('falls back to token decoding when the text is not valid JSON', () => {
    expect(layersFor(`{"d":"${b64(value)}"`, value)?.chain[0]?.layer).toBe('base64');
  });
});

describe('depth', () => {
  const four = b64(b64(b64(b64(value))));

  it('decodes three layers but not four', () => {
    expect(names(layersFor(b64(b64(b64(value))), value))).toEqual(['base64', 'base64', 'base64']);
    expect(layersFor(four, value)).toBeUndefined();
  });

  it('honours a smaller depth', () => {
    expect(layersFor(b64(value), value, 0)).toBeUndefined();
    expect(decodeLayers(four, 1).every((d) => d.chain.length <= 1)).toBe(true);
  });
});

describe('repeats', () => {
  it('keeps both occurrences of the same token, each with its own span', () => {
    const token = b64(value);
    const spans = decodeLayers(`a=${token}&b=${token}`, 3)
      .filter((d) => d.text === value)
      .map((d) => d.chain[0]!.from);
    expect(spans).toEqual([
      [2, 2 + token.length],
      [5 + token.length, 5 + 2 * token.length],
    ]);
  });
});
