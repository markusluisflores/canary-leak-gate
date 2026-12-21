import { readFileSync } from 'node:fs';
import {
  evaluate,
  loadPolicy,
  scan,
  type Canary,
  type FindingsJson,
  type RequestRecord,
} from '@canary-leak-gate/core';
import { describe, expect, it } from 'vitest';
import { toAnnotations } from '../src/report/annotations';
import {
  catalogueResult,
  toFindingsJson,
  validateFindings,
  type RunInput,
} from '../src/report/json';
import { toJobSummary } from '../src/report/summary';

const canaries: Canary[] = [
  { type: 'email', value: 'Canary.X7Q2@Example.Test' },
  { type: 'phone', value: '(403) 555-0142' },
];
const lower = 'canary.x7q2@example.test';
const policy = loadPolicy(
  readFileSync(new URL('../../../privacy.policy.yml', import.meta.url), 'utf8'),
);

const request = (id: string, host: string, over: Partial<RequestRecord> = {}): RequestRecord => ({
  id,
  host,
  method: 'POST',
  url: `http://${host}/collect`,
  headers: { 'content-type': 'application/json' },
  initiator: 'fetch',
  ...over,
});

const run = (requests: RunInput['requests'], over: Partial<RunInput> = {}): RunInput => ({
  runId: 'run-1',
  gitSha: 'abc123',
  ciRunUrl: 'https://github.com/o/r/actions/runs/1',
  startedAt: '2026-12-21T10:00:00.000Z',
  browser: 'chromium 160',
  policy,
  canaries,
  requests,
  violations: requests.flatMap((r) => evaluate(policy, r, scan(r, canaries))),
  ...over,
});

const bytes = (s: string) => new TextEncoder().encode(s);
const pixel = request('r1', 'pixel.adco.localhost', {
  bodyBytes: bytes(JSON.stringify({ em: Buffer.from(lower).toString('base64') })),
});
const chat = request('r2', 'chat.helpbot.localhost', {
  bodyText: JSON.stringify({ messages: [{ role: 'system', content: `Email ${lower}` }] }),
});

describe('toFindingsJson', () => {
  it('validates against the schema', () => {
    const json = toFindingsJson(
      run([pixel, chat], {
        catalogueResults: [
          catalogueResult({
            entryId: 'leak-a',
            kind: 'leak',
            expected: 'finding',
            actual: 'finding',
            reached: true,
          }),
        ],
      }),
    );

    expect(validateFindings(json)).toEqual([]);
    expect(validateFindings(JSON.parse(JSON.stringify(json)))).toEqual([]);
  });

  it('records the run, the canaries with their forms, the requests and the policy', () => {
    const json = toFindingsJson(run([pixel]));

    expect(json).toMatchObject({
      schema_version: '1',
      run_id: 'run-1',
      git_sha: 'abc123',
      ci_run_url: 'https://github.com/o/r/actions/runs/1',
      started_at: '2026-12-21T10:00:00.000Z',
      browser: 'chromium 160',
      detector_version: '0.0.0',
    });
    expect(json.policy_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(json.canaries[0]?.normalised_forms.map((f) => f.text)).toContain(lower);
    expect(json.requests[0]).toMatchObject({
      id: 'r1',
      body_text: expect.stringContaining('"em"'),
    });
    expect(json.policy_rules.map((r) => r.host)).toContain('pixel.adco.localhost');
    expect(json).not.toHaveProperty('catalogue_results');
  });

  it('keeps every decoded string of a chain, in a shared table', () => {
    const input = run([pixel]);
    const json = toFindingsJson(input);

    const restored = json.findings.map((f) => f.decode_chain.map((s) => json.strings[s.to]));
    expect(restored).toEqual(input.violations.map((v) => v.chain.map((s) => s.to)));
    expect(restored.flat()).toContain(lower);
  });

  it('stores a string repeated over many findings once', () => {
    const body = Buffer.from(`${lower} `.repeat(1500)).toString('base64');
    const json = toFindingsJson(run([request('r1', 'pixel.adco.localhost', { bodyText: body })]));

    expect(json.findings.length).toBe(1500);
    expect(json.strings.length).toBe(1);
    expect(JSON.stringify(json).length).toBeLessThan(1024 * 1024);
  });

  it('carries the message index and role of a prompt finding, and of no other', () => {
    const json = toFindingsJson(run([pixel, chat]));
    const [plain, prompt] = json.findings;

    expect(prompt).toMatchObject({ location: 'prompt', message_index: 0, role: 'system' });
    expect(plain).not.toHaveProperty('message_index');
    expect(plain).not.toHaveProperty('role');
    expect(validateFindings(json)).toEqual([]);
  });

  it('keeps the catalogue entry whose page load sent a request', () => {
    const json = toFindingsJson(run([{ ...pixel, entryId: 'control-a' }, chat]));

    expect(json.requests[0]?.entry_id).toBe('control-a');
    expect(json.requests[1]).not.toHaveProperty('entry_id');
    expect(validateFindings(json)).toEqual([]);
  });

  it('flags a request whose body was cut at the cap', () => {
    const big = request('r1', 'pixel.adco.localhost', { bodyText: 'x'.repeat(1024 * 1024 + 1) });
    const json = toFindingsJson(run([big]));

    expect(json.requests[0]?.truncated).toBe(true);
    expect(json.requests[0]?.body_text?.length).toBe(1024 * 1024);
  });
});

describe('findings schema', () => {
  const json = () => JSON.parse(JSON.stringify(toFindingsJson(run([pixel])))) as FindingsJson;

  it('rejects a finding with no request id', () => {
    const broken = json();
    delete (broken.findings[0] as Partial<FindingsJson['findings'][number]>).request_id;

    expect(validateFindings(broken).join()).toContain('request_id');
  });

  it('rejects a message index on a finding that is not in a prompt', () => {
    const broken = json();
    broken.findings[0]!.message_index = 0;

    expect(validateFindings(broken)).not.toEqual([]);
  });

  it('rejects an outcome on an entry that is not a blind spot', () => {
    const result = { entry_id: 'e', expected: 'finding', actual: 'finding', reached: true };
    const row = { ...result, kind: 'leak', result: 'pass' };
    const outcome = 'missedAsDeclared';

    expect(validateFindings({ ...json(), catalogue_results: [row] })).toEqual([]);
    expect(validateFindings({ ...json(), catalogue_results: [{ ...row, outcome }] })).not.toEqual(
      [],
    );
  });

  it('rejects an unknown key', () => {
    expect(validateFindings({ ...json(), extra: 1 })).not.toEqual([]);
  });
});

describe('catalogue results', () => {
  const blind = (actual: 'finding' | 'none', reached: boolean) =>
    catalogueResult({ entryId: 'blind-a', kind: 'blind_spot', expected: 'miss', actual, reached });

  it('passes a blind spot caught although declared', () => {
    expect(blind('finding', true)).toMatchObject({
      outcome: 'caughtAlthoughDeclared',
      result: 'pass',
    });
  });

  it('passes a blind spot missed as declared', () => {
    expect(blind('none', true)).toMatchObject({ outcome: 'missedAsDeclared', result: 'pass' });
  });

  it('keeps reached false on a blind spot not exercised', () => {
    expect(blind('none', false)).toMatchObject({
      outcome: 'notExercised',
      reached: false,
      result: 'pass',
    });
  });

  it('fails loudly on a blind-spot finding that nothing reached', () => {
    expect(() => blind('finding', false)).toThrow(/blind-a.*harness/);
    expect(() =>
      toFindingsJson(
        run([], {
          catalogueResults: [
            {
              entryId: 'blind-a',
              kind: 'blind_spot',
              expected: 'miss',
              actual: 'finding',
              reached: false,
              result: 'pass',
            },
          ],
        }),
      ),
    ).toThrow(/blind-a.*harness/);
  });

  it('refuses an outcome or result that does not follow from the observation', () => {
    const wrong = { ...blind('none', true), outcome: 'notExercised' as const };

    expect(() => toFindingsJson(run([], { catalogueResults: [wrong] }))).toThrow(/blind-a/);
  });

  it.each([
    ['leak', 'finding', 'finding', 'pass'],
    ['leak', 'finding', 'none', 'fail'],
    ['control', 'none', 'none', 'pass'],
    ['control', 'none', 'finding', 'fail'],
  ] as const)('judges a %s expecting %s that gave %s as %s', (kind, expected, actual, result) => {
    // `reached` is only meaningful for a blind spot.
    const judged = catalogueResult({ entryId: 'e', kind, expected, actual, reached: false });

    expect(judged.result).toBe(result);
    expect(judged).not.toHaveProperty('outcome');
  });

  it('gives an unrealisable entry no outcome and lists it as not run', () => {
    const skipped = catalogueResult({
      entryId: 'unrealisable-cookie-email',
      kind: 'unrealisable',
      expected: 'miss',
      actual: 'none',
      reached: false,
    });
    const json = toFindingsJson(run([], { catalogueResults: [skipped] }));

    expect(skipped).not.toHaveProperty('outcome');
    expect(toJobSummary(json)).toMatch(/Not run[^\n]*unrealisable-cookie-email/);
    expect(validateFindings(json)).toEqual([]);
  });
});

describe('toJobSummary', () => {
  it('names host, data type and transform in a table', () => {
    const summary = toJobSummary(toFindingsJson(run([pixel, chat])));

    expect(summary).toMatch(/\| pixel\.adco\.localhost \| email \| [^|]*email[^|]* \|/);
    expect(summary).toContain('| prompt, message 0 (system) |');
    expect(summary).toContain('2 violations');
  });

  it('says so when there is nothing to report', () => {
    expect(toJobSummary(toFindingsJson(run([])))).toContain('No violations');
  });

  it('escapes what a page controls', () => {
    const odd = request('r1', 'pixel.adco.localhost', {
      url: `http://pixel.adco.localhost/c?a%7Cb%0A%3Cimg%3E=${lower}`,
    });
    const summary = toJobSummary(toFindingsJson(run([odd])));

    expect(summary).toContain('a\\|b &lt;img>');
    expect(summary).not.toContain('<img>');
  });

  it('lists failures and blind-spot outcomes by name', () => {
    const summary = toJobSummary(
      toFindingsJson(
        run([], {
          catalogueResults: [
            catalogueResult({
              entryId: 'leak-missed',
              kind: 'leak',
              expected: 'finding',
              actual: 'none',
              reached: true,
            }),
            catalogueResult({
              entryId: 'blind-caught',
              kind: 'blind_spot',
              expected: 'miss',
              actual: 'finding',
              reached: true,
            }),
          ],
        }),
      ),
    );

    expect(summary).toMatch(/Failed[^\n]*leak-missed/);
    expect(summary).toMatch(/caught although declared[^\n]*blind-caught/);
  });

  it('cuts a very long name, so that it cannot push the other rows out', () => {
    const long = request('r1', 'pixel.adco.localhost', {
      url: `http://pixel.adco.localhost/c?${'k'.repeat(1_000_000)}=${lower}`,
    });
    const after = request('r2', 'chat.helpbot.localhost', { bodyText: `e=${lower}` });
    const summary = toJobSummary(toFindingsJson(run([long, after])));

    expect(summary).toContain('| chat.helpbot.localhost | email |');
    expect(summary).toContain(`${'k'.repeat(100)}`);
    expect(summary.length).toBeLessThan(2000);
    expect(summary).not.toContain('more rows');
  });

  it('stays under 1 MiB and says how many rows it left out', () => {
    const query = Array.from({ length: 6000 }, (_, i) => `k${i}${'x'.repeat(200)}=${lower}`);
    const many = request('r1', 'pixel.adco.localhost', {
      url: `http://pixel.adco.localhost/c?${query.join('&')}`,
    });
    const summary = toJobSummary(toFindingsJson(run([many])));

    expect(new TextEncoder().encode(summary).length).toBeLessThan(1024 * 1024);
    expect(summary).toMatch(/\d+ more rows not shown/);
  });
});

describe('toAnnotations', () => {
  const hosts = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      request(`r${i}`, `v${i}.localhost`, { bodyText: `e=${lower}` }),
    );

  it('writes one error naming host, data type and transform', () => {
    const [line, ...rest] = toAnnotations(toFindingsJson(run(hosts(1))));

    expect(line).toMatch(/^::error title=v0\.localhost email [^:]+::/);
    expect(rest).toEqual([]);
  });

  it('is capped at 10 errors plus a line counting the rest', () => {
    const lines = toAnnotations(toFindingsJson(run(hosts(13))));

    expect(lines).toHaveLength(11);
    expect(lines.slice(0, 10).every((l) => l.startsWith('::error title='))).toBe(true);
    expect(lines[10]).toBe('::notice title=Canary Leak Gate::3 more in the job summary');
  });

  it('gives one error for a leak repeated to one host', () => {
    const twice = [hosts(1)[0]!, { ...hosts(1)[0]!, id: 'again' }];

    expect(toAnnotations(toFindingsJson(run(twice)))).toHaveLength(1);
  });

  it('escapes what a page controls', () => {
    const odd = request('r1', 'pixel.adco.localhost', {
      url: `http://pixel.adco.localhost/c?a%0A%3A%3Aerror%25=${lower}`,
    });
    const [line] = toAnnotations(toFindingsJson(run([odd])));

    expect(line).not.toContain('\n');
    expect(line).toContain('a%0A::error%25');
  });

  it('cuts a very long name and keeps the occurrence count', () => {
    const long = request('r1', 'pixel.adco.localhost', {
      url: `http://pixel.adco.localhost/c?${'k'.repeat(1_000_000)}=${lower}`,
    });
    const [line] = toAnnotations(toFindingsJson(run([long])));

    expect(line!.length).toBeLessThan(500);
    expect(line).toContain('k'.repeat(100));
    expect(line).toMatch(/1 occurrence$/);
  });

  it('writes nothing for a clean run', () => {
    expect(toAnnotations(toFindingsJson(run([])))).toEqual([]);
  });
});

describe('request ids', () => {
  it('refuses two requests with one id, which findings could not tell apart', () => {
    expect(() => toFindingsJson(run([pixel, pixel]))).toThrow(/r1.*twice/);
  });

  it('refuses a violation of a request that is not listed', () => {
    const input = run([pixel]);

    expect(() => toFindingsJson({ ...input, requests: [] })).toThrow(/r1/);
  });
});
