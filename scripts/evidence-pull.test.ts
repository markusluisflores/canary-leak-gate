import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pullEvidence, type Run } from './evidence-pull';

const findings = (over: Record<string, unknown> = {}) => ({
  schema_version: '1',
  run_id: '1',
  git_sha: 'abc',
  detector_version: '0.0.0',
  policy_hash: 'a'.repeat(64),
  browser: 'chromium',
  started_at: '2026-12-22T00:00:00.000Z',
  ci_run_url: '',
  canaries: [],
  requests: [],
  strings: [],
  findings: [],
  policy_rules: [],
  ...over,
});

const violation = {
  request_id: 'r1',
  part: 'query',
  part_key: 'em',
  canary_type: 'email',
  transform: 'typed(email)',
  decode_chain: [],
  raw_start: 0,
  raw_end: 1,
  decoded_start: 0,
  decoded_end: 1,
  location: 'plain',
  truncated: false,
  rule: null,
};

const run = (number: number, conclusion: string, json: unknown): Run => ({
  number,
  url: `https://github.com/o/r/actions/runs/${number}`,
  conclusion,
  findings: json,
});

const good: Record<string, Run> = {
  '11': run(1, 'failure', findings({ findings: [violation] })),
  '22': run(2, 'success', findings()),
  '33': run(3, 'success', findings({ findings: [violation], catalogue_results: [] })),
};
const ids = { red: '11', green: '22', catalogue: '33' };

let root: string;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'evidence-'))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

const pull = (runs: Record<string, Run>) =>
  pullEvidence(ids, { root, fetchRun: (id) => runs[id]! });
const data = (name: string) =>
  JSON.parse(readFileSync(join(root, 'apps/site/src/data', name), 'utf8')) as unknown;

describe('evidence-pull', () => {
  it('writes each run’s findings, number and URL, and records the ids', () => {
    pull(good);
    expect(data('red.json')).toEqual(good['11']!.findings);
    expect(data('runs.json')).toMatchObject({
      green: { id: '22', number: 2, url: 'https://github.com/o/r/actions/runs/2' },
    });
    expect(JSON.parse(readFileSync(join(root, 'evidence.json'), 'utf8'))).toEqual(ids);
  });

  const refused = (id: string, bad: Run, message: RegExp) => {
    expect(() => pull({ ...good, [id]: bad })).toThrow(message);
    expect(existsSync(join(root, 'apps'))).toBe(false);
    expect(existsSync(join(root, 'evidence.json'))).toBe(false);
  };

  it('rejects JSON that fails the schema, and writes nothing', () => {
    refused('33', run(3, 'success', { schema_version: '1' }), /catalogue.*schema|schema/);
  });

  it('rejects a run that is not what its place says', () => {
    refused('11', good['22']!, /red/);
    refused('22', good['11']!, /green/);
    refused('33', good['22']!, /catalogue/);
  });
});
