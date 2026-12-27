import {
  evaluate,
  loadPolicy,
  MAX_BODY_BYTES,
  scan,
  type RequestRecord,
} from '@canary-leak-gate/core';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRequestText } from '../src/paste/parse';
import { scanPasted } from '../src/paste/scan';

const policy = loadPolicy(
  readFileSync(new URL('../../../privacy.policy.yml', import.meta.url), 'utf8'),
);
const canaries = [
  { type: 'email' as const, value: 'Canary.Abc123@Example.Test', normalised_forms: [] },
  { type: 'phone' as const, value: '(403) 555-0164', normalised_forms: [] },
];

const HEAD =
  'POST /c?v=1 HTTP/1.1\nHost: pixel.adco.localhost:8080\nContent-Type: application/json\n\n';
const BODY = '{\n  "em": "canary.abc123@example.test"\n}';

const parsed = (text: string) => {
  const result = parseRequestText(text);
  if (!result.ok) throw new Error(result.error);
  return result.req;
};
const error = (text: string) => {
  const result = parseRequestText(text);
  return result.ok ? '' : result.error;
};

describe('parseRequestText', () => {
  it('reads the request line, headers and body of a raw message', () => {
    expect(parsed(HEAD + BODY)).toMatchObject({
      method: 'POST',
      host: 'pixel.adco.localhost',
      url: 'http://pixel.adco.localhost:8080/c?v=1',
      headers: { Host: 'pixel.adco.localhost:8080', 'Content-Type': 'application/json' },
      bodyText: BODY,
    });
  });

  it('parses CRLF and LF identically', () => {
    expect(parsed((HEAD + BODY).replaceAll('\n', '\r\n'))).toEqual(parsed(HEAD + BODY));
  });

  it.each(['', '   \n\t '])(
    'empty text returns an error naming the expected format: %j',
    (text) => {
      expect(error(text)).toMatch(/raw HTTP request.*URL/);
    },
  );

  it('request line only parses with no body', () => {
    const req = parsed('GET http://pixel.adco.localhost/c?em=x HTTP/1.1');
    expect(req).toMatchObject({ method: 'GET', host: 'pixel.adco.localhost', headers: {} });
    expect(req.bodyText).toBeUndefined();
  });

  it('a request line with a path and no Host header says what is missing', () => {
    expect(error('GET /c HTTP/1.1')).toMatch(/Host header/);
  });

  it('takes the host of a full URL over the Host header, as a server does', () => {
    expect(parsed('GET http://a.localhost/x HTTP/1.1\nHost: b.localhost').host).toBe('a.localhost');
  });

  it('bare URL becomes a GET', () => {
    expect(parsed('  https://Pixel.Adco.localhost:8443/c?em=a%40b.test\n')).toEqual({
      id: 'pasted',
      method: 'GET',
      host: 'pixel.adco.localhost',
      url: 'https://Pixel.Adco.localhost:8443/c?em=a%40b.test',
      headers: {},
      initiator: 'other',
    });
  });

  it('joins a repeated header under one name, whatever its case', () => {
    const req = parsed(
      'GET / HTTP/1.1\nHost: a.localhost\nX-A: 1\nx-a: 2\nCookie: a=1\nCookie: b=2\n__proto__: p',
    );
    expect(req.headers['X-A']).toBe('1, 2');
    expect(req.headers['Cookie']).toBe('a=1; b=2');
    expect(Object.keys(req.headers)).toContain('__proto__');
  });

  it('keeps a backslash in the query or fragment, which a browser sends or drops as it is', () => {
    const url = 'http://pixel.adco.localhost/?d=a\\u0040b#c\\d';
    expect(parsed(url)).toMatchObject({ host: 'pixel.adco.localhost', url });
    expect(parsed(`GET ${url} HTTP/1.1`).url).toBe(url);
  });

  it.each([
    'http://a.localhost/x\\y?q=1',
    'hello there',
    'www.example.test/path',
    'http://a.localhost/x y',
    'http://a.localhost\\@b.localhost/',
    'http://',
    '\u001f\u008b\b\u0000\ufffd\ufffd',
    'GET /x HTTP/1.1\nnot a header\n\nbody',
  ])('rejects what is neither a request nor a URL, with the reason: %j', (text) => {
    expect(error(text)).not.toBe('');
  });

  it('refuses more than 500 header lines, past which scanning takes seconds', () => {
    const message = (n: number) =>
      `GET http://a.localhost/ HTTP/1.1\n${Array.from({ length: n }, (_, i) => `h${i}: v`).join('\n')}`;
    expect(Object.keys(parsed(message(500)).headers)).toHaveLength(500);
    expect(error(message(501))).toMatch(/500 header/);
  });

  it('refuses text over 1 MiB, the size at which the gate fails a body', () => {
    expect(error(`${HEAD}${'é'.repeat(MAX_BODY_BYTES / 2)}`)).toMatch(/1 MiB/);
  });

  it(
    'binary-looking text returns an error or a bounded scan, never hangs',
    { timeout: 10_000 },
    () => {
      let state = 1;
      const noise = Array.from({ length: 300_000 }, () => {
        state = (state * 48_271) % 2_147_483_647;
        return String.fromCharCode(state % 256);
      }).join('');
      expect(scanPasted(noise, canaries, policy).ok).toBe(false);
      expect(scanPasted(HEAD + noise, canaries, policy).ok).toBe(true);
    },
  );
});

describe('scanPasted', () => {
  it('unlisted host is a violation under default deny', () => {
    const result = scanPasted(
      'http://nobody.localhost/?em=canary.abc123%40example.test',
      canaries,
      policy,
    );
    expect(result.ok && result.run.findings.map((f) => [f.canary_type, f.rule])).toEqual([
      ['email', null],
    ]);
  });

  it('counts what a host may receive apart from the violations', () => {
    const result = scanPasted('http://api.prequal.localhost/?phone=4035550164', canaries, policy);
    expect(result).toMatchObject({ ok: true, allowed: 1, run: { findings: [] } });
  });

  it('paste findings equal Node findings for the same input (AC18)', () => {
    const req: RequestRecord = {
      id: 'pasted',
      host: 'chat.helpbot.localhost',
      method: 'POST',
      url: 'http://chat.helpbot.localhost/v1?p=%28403%29+555-0164',
      headers: { Host: 'chat.helpbot.localhost', 'Content-Type': 'application/json' },
      bodyText: '{"messages":[{"role":"user","content":"I am canary.abc123@example.test"}]}',
      initiator: 'other',
    };
    const text = `POST /v1?p=%28403%29+555-0164 HTTP/1.1\nHost: chat.helpbot.localhost\nContent-Type: application/json\n\n${req.bodyText}`;
    const node = evaluate(policy, req, scan(req, canaries));
    const result = scanPasted(text, canaries, policy);
    expect(node).toHaveLength(2);
    expect(
      result.ok &&
        result.run.findings.map((f) => [
          f.part,
          f.part_key,
          f.canary_type,
          f.transform,
          f.raw_start,
          f.raw_end,
          f.location,
          f.message_index,
        ]),
    ).toEqual(
      node.map((v) => [
        v.part,
        v.partKey,
        v.canaryType,
        v.transform,
        v.rawStart,
        v.rawEnd,
        v.location,
        v.messageIndex,
      ]),
    );
  });
});
