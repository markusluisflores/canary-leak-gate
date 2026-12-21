import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  evaluate,
  exitCode,
  loadPolicy,
  PolicyError,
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
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const sha256Email = 'sha256(trim+lowercase(email)) hex';

const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const committed = loadPolicy(read('privacy.policy.yml'));

const base = `version: 1
dataTypes: [email, phone, sin, postal, name]
default: deny
`;
const withHosts = (hosts: string) => loadPolicy(`${base}hosts:\n${hosts}`);
const oneHost = (host: string, allow = '[email]') =>
  withHosts(`  - host: '${host}'\n    allow: ${allow}\n`);

const request = (host: string, over: Partial<RequestRecord> = {}): RequestRecord => ({
  id: 'r1',
  host,
  method: 'POST',
  url: `http://${host}/collect`,
  headers: { 'content-type': 'application/json' },
  initiator: 'fetch',
  ...over,
});

const judge = (policy: ReturnType<typeof loadPolicy>, req: RequestRecord) =>
  evaluate(policy, req, scan(req, all));

const plainEmail = (host: string) => request(host, { bodyText: `e=${lower}` });
const allowed = (policy: ReturnType<typeof loadPolicy>, host: string) =>
  judge(policy, plainEmail(host)).length === 0;

const error = (yaml: string): string => {
  try {
    loadPolicy(yaml);
  } catch (e) {
    expect(e).toBeInstanceOf(PolicyError);
    return (e as Error).message;
  }
  throw new Error('the policy loaded');
};

const valid = {
  version: 1,
  dataTypes: ['email'],
  default: 'deny',
  hosts: [{ host: 'api.prequal.localhost', allow: ['email'] }],
};
const host = valid.hosts[0]!;

/** Documents the loader and the published schema must both refuse, and the key each is named by. */
const invalid: [string, unknown, RegExp][] = [
  ['unknown top-level key', { ...valid, defualt: 'deny' }, /defualt: unknown key/],
  ['unknown host key', { ...valid, hosts: [{ ...host, alow: [] }] }, /hosts\[0\]\.alow: unknown/],
  ['missing version', { ...valid, version: undefined }, /version/],
  ['another version', { ...valid, version: 2 }, /version/],
  ['version as text', { ...valid, version: '1' }, /version/],
  ['default allow', { ...valid, default: 'allow' }, /default/],
  ['missing default', { ...valid, default: undefined }, /default/],
  ['no data types', { ...valid, dataTypes: [] }, /dataTypes/],
  ['unknown data type', { ...valid, dataTypes: ['emial'] }, /dataTypes\[0\]/],
  ['repeated data type', { ...valid, dataTypes: ['email', 'email'] }, /dataTypes\[1\]/],
  ['missing hosts', { ...valid, hosts: undefined }, /hosts/],
  ['hosts as a map', { ...valid, hosts: {} }, /hosts/],
  ['host entry as text', { ...valid, hosts: ['a.localhost'] }, /hosts\[0\]/],
  ['missing host', { ...valid, hosts: [{ allow: [] }] }, /hosts\[0\]\.host/],
  ['missing allow', { ...valid, hosts: [{ host: 'a.localhost' }] }, /hosts\[0\]\.allow/],
  ['allow as text', { ...valid, hosts: [{ ...host, allow: 'email' }] }, /hosts\[0\]\.allow/],
  ['unknown allowed type', { ...valid, hosts: [{ ...host, allow: ['dob'] }] }, /allow\[0\]/],
  ['host with a port', { ...valid, hosts: [{ ...host, host: 'a.localhost:80' }] }, /\.host/],
  ['host with a scheme', { ...valid, hosts: [{ ...host, host: 'http://a' }] }, /\.host/],
  ['bare wildcard', { ...valid, hosts: [{ ...host, host: '*' }] }, /\.host/],
  ['wildcard inside', { ...valid, hosts: [{ ...host, host: 'a.*.localhost' }] }, /\.host/],
  ['glued wildcard', { ...valid, hosts: [{ ...host, host: '*adco.localhost' }] }, /\.host/],
  ['category not text', { ...valid, hosts: [{ ...host, category: 1 }] }, /category/],
  ['note not text', { ...valid, hosts: [{ ...host, note: [] }] }, /note/],
  ['not a mapping', ['version'], /policy/],
];

describe('loadPolicy', () => {
  it('reads a valid policy, lowercasing host patterns and dropping a trailing dot', () => {
    const policy = oneHost('*.AdCo.Localhost.');

    expect(policy.hosts).toEqual([{ host: '*.adco.localhost', allow: ['email'] }]);
    expect(policy).toMatchObject({ version: 1, default: 'deny' });
  });

  it.each(invalid)('refuses %s and names the key', (_, document, key) => {
    expect(error(JSON.stringify(document))).toMatch(key);
  });

  it.each([
    ['text that is not YAML', 'hosts: [', /YAML|flow/i],
    ['a repeated key', `${base}hosts: []\nhosts: []\n`, /unique/i],
    ['two documents', `${base}hosts: []\n---\n${base}hosts: []\n`, /document/i],
    ['an empty file', '', /policy/],
    ['an unresolved tag', `${base}hosts: !nope []\n`, /tag/i],
    [
      'an alias bomb',
      `a: &a [x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: [*c,*c,*c,*c,*c,*c,*c,*c,*c]\n`,
      /alias/i,
    ],
  ])('refuses %s', (_, yaml, message) => {
    expect(error(yaml)).toMatch(message);
  });

  it('refuses two entries for one host, however they are written', () => {
    const hosts = `  - { host: a.localhost, allow: [] }\n  - { host: A.localhost., allow: [email] }\n`;

    expect(error(`${base}hosts:\n${hosts}`)).toMatch(/hosts\[1\]\.host/);
  });
});

describe('policy.schema.json', () => {
  const validate = new Ajv().compile(JSON.parse(read('policy.schema.json')) as object);
  const json = (document: unknown) => JSON.parse(JSON.stringify(document)) as unknown;

  it('accepts what the loader accepts', () => {
    expect(validate(json(valid))).toBe(true);
    expect(validate(parse(read('privacy.policy.yml')))).toBe(true);
  });

  it.each(invalid)('also refuses %s', (_, document) => {
    expect(validate(json(document))).toBe(false);
  });
});

describe('evaluate', () => {
  it('flags a canary sent to an unlisted host under default deny, with no rule', () => {
    const [violation] = judge(committed, plainEmail('collector.evil.localhost'));

    expect(violation).toMatchObject({ canaryType: 'email', rule: null, location: 'plain' });
  });

  it('flags a hashed email sent to a host that allows nothing, naming the rule', () => {
    const req = request('pixel.adco.localhost', {
      bodyText: JSON.stringify({ ud: { em: sha256(lower) } }),
    });

    expect(judge(committed, req)).toMatchObject([
      { transform: sha256Email, rule: 'pixel.adco.localhost' },
    ]);
  });

  it('allows all five types to the first party', () => {
    const body = JSON.stringify(all.map((c) => c.value));

    expect(scan(request('api.prequal.localhost', { bodyText: body }), all)).not.toHaveLength(0);
    expect(judge(committed, request('api.prequal.localhost', { bodyText: body }))).toEqual([]);
    expect(judge(committed, request('app.prequal.localhost', { bodyText: body }))).toEqual([]);
  });

  it('flags only the types a host does not allow', () => {
    const req = request('a.localhost', { bodyText: `${lower} 046454286` });

    expect(judge(oneHost('a.localhost'), req).map((v) => v.canaryType)).toEqual(['sin']);
  });

  it('flags a type that dataTypes leaves out: the list does not allow anything', () => {
    const policy = loadPolicy(
      'version: 1\ndataTypes: [sin]\ndefault: deny\nhosts: [{ host: a.localhost, allow: [] }]\n',
    );

    expect(judge(policy, plainEmail('a.localhost'))).toHaveLength(1);
  });

  it('keeps every field of the finding and leaves the findings as they were', () => {
    const req = plainEmail('a.localhost');
    const findings = scan(req, all);
    const copy = structuredClone(findings);

    const violations = evaluate(oneHost('b.localhost'), req, findings);

    expect(violations).toEqual(copy.map((f) => ({ ...f, rule: null })));
    expect(findings).toEqual(copy);
  });
});

describe('host matching', () => {
  const exact = oneHost('pixel.adco.localhost');
  const wildcard = oneHost('*.adco.localhost');

  it('ignores case, a trailing dot and a port', () => {
    for (const written of [
      'PIXEL.AdCo.localhost',
      'pixel.adco.localhost.',
      'pixel.adco.localhost:8080',
      'Pixel.adco.localhost.:80',
    ]) {
      expect(allowed(exact, written), written).toBe(true);
      expect(allowed(wildcard, written), written).toBe(true);
    }
  });

  it('matches an exact pattern against that name only', () => {
    for (const other of [
      'evilpixel.adco.localhost',
      'a.pixel.adco.localhost',
      'pixel.adco.localhost.evil.test',
      'pixel.adco.localhost:8080.evil.test',
      'pixel.adco.localhost@evil.test',
      'pixel.adco.localhost..',
      '',
    ]) {
      expect(allowed(exact, other), other).toBe(false);
    }
  });

  it('matches *. against names under the domain, not the domain or a look-alike', () => {
    expect(allowed(wildcard, 'pixel.adco.localhost')).toBe(true);
    expect(allowed(wildcard, 'a.b.adco.localhost')).toBe(true);
    for (const other of [
      'adco.localhost',
      '.adco.localhost',
      'x..adco.localhost',
      'eviladco.localhost',
      'evil-adco.localhost',
      'pixel.adco.localhost.evil.test',
    ]) {
      expect(allowed(wildcard, other), other).toBe(false);
    }
  });

  it('prefers the exact entry, then the longest wildcard, whatever the order', () => {
    const entries = [
      `  - { host: '*.localhost', allow: [email] }\n`,
      `  - { host: '*.adco.localhost', allow: [] }\n`,
      `  - { host: ok.adco.localhost, allow: [email] }\n`,
    ];
    for (const order of [entries, [...entries].reverse()]) {
      const policy = withHosts(order.join(''));

      expect(allowed(policy, 'ok.adco.localhost')).toBe(true);
      expect(allowed(policy, 'other.localhost')).toBe(true);
      expect(judge(policy, plainEmail('pixel.adco.localhost'))).toMatchObject([
        { rule: '*.adco.localhost' },
      ]);
    }
  });
});

describe('prompt location', () => {
  const chat = (body: unknown, hostname = 'chat.helpbot.localhost') =>
    judge(committed, request(hostname, { bodyText: JSON.stringify(body) })).map((v) => v.location);

  it.each([
    ['message content', { messages: [{ role: 'system', content: `Email ${lower}` }] }],
    ['content parts', { messages: [{ role: 'user', content: [{ type: 'text', text: lower }] }] }],
    ['a prompt', { prompt: `Email ${lower}` }],
    ['an input string', { input: lower }],
    ['an input list', { input: [{ role: 'user', content: [{ text: lower }] }] }],
  ])('is prompt for %s sent to an ai host', (_, body) => {
    expect(chat(body)).toEqual(['prompt']);
  });

  it('is plain for a value beside the messages', () => {
    expect(
      chat({ messages: [{ role: 'user', content: 'hello' }], user: { email: lower } }),
    ).toEqual(['plain']);
  });

  it.each([
    ['a body that is not chat-shaped', { email: lower }],
    ['a list', [lower]],
    ['messages that hold no content', { messages: [lower] }],
  ])('is plain for %s', (_, body) => {
    expect(chat(body)).toEqual(['plain']);
  });

  it('is plain for a chat body sent to a host not tagged ai', () => {
    expect(chat({ prompt: lower }, 'pixel.adco.localhost')).toEqual(['plain']);
  });

  it('is plain outside the body and in a body that is not JSON', () => {
    const query = request('chat.helpbot.localhost', {
      url: `http://chat.helpbot.localhost/c?prompt=${lower}`,
      bodyText: '{"prompt":"hi"}',
    });

    expect(judge(committed, query).map((v) => v.location)).toEqual(['plain']);
    expect(judge(committed, plainEmail('chat.helpbot.localhost'))[0]?.location).toBe('plain');
  });

  it('is plain for a JSON value outside the body that repeats a prompt', () => {
    const req = request('chat.helpbot.localhost', {
      url: `http://chat.helpbot.localhost/c?d={"e":"${lower}"}`,
      bodyText: JSON.stringify({ prompt: lower }),
    });

    expect(judge(committed, req).map((v) => [v.part, v.location])).toEqual([
      ['query', 'plain'],
      ['body', 'prompt'],
    ]);
  });

  it('reads deeply nested content without overflowing', () => {
    const deep = '['.repeat(50_000) + JSON.stringify(lower) + ']'.repeat(50_000);
    const req = request('chat.helpbot.localhost', { bodyText: `{"input":${deep}}` });

    expect(judge(committed, req).map((v) => v.location)).toEqual(['prompt']);
  });
});

describe('prompt message index and role', () => {
  const judged = (body: string, hostname = 'chat.helpbot.localhost') =>
    judge(committed, request(hostname, { bodyText: body }));
  const where = (body: unknown) =>
    judged(JSON.stringify(body)).map(({ location, messageIndex, role }) => ({
      location,
      messageIndex,
      role,
    }));

  it('names the message of a prompt violation and its role', () => {
    const body = {
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: [{ type: 'text', text: lower }] },
      ],
    };

    expect(where(body)).toEqual([{ location: 'prompt', messageIndex: 1, role: 'user' }]);
  });

  it('tells two messages with the same content apart', () => {
    const body = {
      messages: [
        { role: 'user', content: lower },
        { content: lower, role: 'assistant' },
      ],
    };

    expect(where(body).map((v) => [v.messageIndex, v.role])).toEqual([
      [0, 'user'],
      [1, 'assistant'],
    ]);
  });

  it('gives no role to a message without a text role', () => {
    const [violation] = judged(JSON.stringify({ messages: [{ role: 7, content: lower }] }));

    expect(violation).toMatchObject({ location: 'prompt', messageIndex: 0 });
    expect(violation).not.toHaveProperty('role');
  });

  it.each([
    ['a prompt field', { prompt: lower }],
    ['an input field', { input: lower }],
  ])('has neither for %s, which is no message', (_, body) => {
    const [violation] = judged(JSON.stringify(body));

    expect(violation?.location).toBe('prompt');
    expect(violation).not.toHaveProperty('messageIndex');
    expect(violation).not.toHaveProperty('role');
  });

  it('carries neither on a violation that is not in a prompt', () => {
    const body = { messages: [{ role: 'user', content: 'hi' }], user: { email: lower } };
    const elsewhere = judged(JSON.stringify(body));
    const otherHost = judged(
      JSON.stringify({ messages: [{ role: 'user', content: lower }] }),
      'pixel.adco.localhost',
    );

    for (const violation of [...elsewhere, ...otherHost]) {
      expect(violation.location).toBe('plain');
      expect(violation).not.toHaveProperty('messageIndex');
      expect(violation).not.toHaveProperty('role');
    }
    expect(elsewhere.length + otherHost.length).toBe(2);
  });

  it('is plain for a copy of a prompt string elsewhere in the body', () => {
    const body = { user: lower, messages: [{ role: 'user', content: lower }] };

    expect(where(body).map((v) => [v.location, v.messageIndex])).toEqual([
      ['plain', undefined],
      ['prompt', 0],
    ]);
  });

  it('reads keys that stand apart from their colon', () => {
    const body = `{ "messages" :\n[ { "role"\t: "user" , "content" : "${lower}" } ] }`;

    expect(judged(body).map((v) => [v.location, v.messageIndex, v.role])).toEqual([
      ['prompt', 0, 'user'],
    ]);
  });

  it('keeps the index through escaped quotes and keys that look like literals', () => {
    const body = `{"messages":[{"a \\" b":"x\\":","role":"user","content":"\\"q\\" ${lower}"}]}`;

    expect(judged(body).map((v) => [v.location, v.messageIndex, v.role])).toEqual([
      ['prompt', 0, 'user'],
    ]);
  });
});

describe('exitCode', () => {
  const run = (violations: number, policyInvalid = false, captureIncomplete = false) =>
    exitCode({ violations, policyInvalid, captureIncomplete });

  it('is 0 with no violations, 1 with any', () => {
    expect(run(0)).toBe(0);
    expect(run(3)).toBe(1);
  });

  it('is 2 for an invalid policy, over everything else', () => {
    let policyInvalid = false;
    try {
      loadPolicy('version: 1\nnope: true\n');
    } catch (e) {
      policyInvalid = e instanceof PolicyError;
    }

    expect(run(0, policyInvalid)).toBe(2);
    expect(run(2, policyInvalid, true)).toBe(2);
  });

  it('is 3 for an incomplete capture, with or without violations', () => {
    expect(run(0, false, true)).toBe(3);
    expect(run(2, false, true)).toBe(3);
  });

  it('never passes on a count that is not zero', () => {
    expect(run(Number.NaN)).toBe(1);
    expect(run(-1)).toBe(1);
  });
});
