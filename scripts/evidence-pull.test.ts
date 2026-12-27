import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pullEvidence, pullHoldout, type Run } from './evidence-pull';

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

const run = (number: number, conclusion: string, workflowName: string, json: unknown): Run => ({
  number,
  url: `https://github.com/o/r/actions/runs/${number}`,
  conclusion,
  workflowName,
  headSha: 'abc',
  findings: json,
});

/** A run that is right in every way for its place but the ones given. */
const slot = {
  '11': (over = {}) =>
    run(1, 'failure', 'Gate', findings({ run_id: '11', findings: [violation], ...over })),
  '22': (over = {}) => run(2, 'success', 'Gate', findings({ run_id: '22', ...over })),
  '33': (over = {}) =>
    run(
      3,
      'success',
      'Catalogue',
      findings({ run_id: '33', findings: [violation], catalogue_results: [], ...over }),
    ),
};

const good: Record<string, Run> = {
  '11': slot['11'](),
  '22': slot['22'](),
  '33': slot['33'](),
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
    refused('33', { ...good['33']!, findings: { schema_version: '1' } }, /catalogue.*schema/);
  });

  it('rejects a run that is not what its place says', () => {
    // The other run's conclusion and contents under this place's own id, commit and workflow.
    refused('11', { ...slot['11']({ findings: [] }), conclusion: 'success' }, /not a red run/);
    refused(
      '22',
      { ...slot['22']({ findings: [violation] }), conclusion: 'failure' },
      /not a green/,
    );
    refused('33', slot['33']({ catalogue_results: undefined }), /not a catalogue run/);
  });

  it('rejects findings that name another run id', () => {
    refused('33', slot['33']({ run_id: '34' }), /run_id 34/);
  });

  it('rejects findings of another commit than the run’s', () => {
    refused('22', slot['22']({ git_sha: 'def' }), /git_sha def/);
  });

  it('rejects a run of another workflow', () => {
    refused('11', { ...good['11']!, workflowName: 'Catalogue' }, /workflow Catalogue/);
    refused('22', { ...good['22']!, workflowName: 'CI' }, /workflow CI/);
    refused('33', { ...good['33']!, workflowName: 'Gate' }, /workflow Gate/);
  });
});

describe('evidence-pull --holdout', () => {
  const sha = 'a'.repeat(64);
  const result = { run_id: '44', git_sha: 'abc', holdout_sha256: sha };
  const good = run(4, 'success', 'Hold-out', result);
  const pullHeld = (held: Run) => {
    mkdirSync(join(root, 'catalogue'), { recursive: true });
    writeFileSync(join(root, 'catalogue', 'holdout.sha256'), `${sha}\n`);
    pullHoldout('44', { root, fetchRun: () => held });
  };

  it('copies the result into the site data', () => {
    pullHeld(good);
    expect(data('holdout-result.json')).toEqual(result);
  });

  it('refuses to overwrite a recorded result', () => {
    pullHeld(good);
    expect(() => pullHeld(run(5, 'success', 'Hold-out', { ...result, more: 1 }))).toThrow(
      /never overwritten/,
    );
    expect(data('holdout-result.json')).toEqual(result);
  });

  it('rejects a run that is not the hold-out run it names', () => {
    const bad: [Run, RegExp][] = [
      [{ ...good, workflowName: 'Gate' }, /workflow Gate/],
      [{ ...good, conclusion: 'failure' }, /failure/],
      [{ ...good, findings: { ...result, run_id: '45' } }, /run_id 45/],
      [{ ...good, findings: { ...result, git_sha: 'def' } }, /git_sha def/],
      [{ ...good, findings: { ...result, holdout_sha256: 'b'.repeat(64) } }, /hash/],
      [{ ...good, findings: null }, /run_id/],
    ];
    for (const [held, message] of bad) expect(() => pullHeld(held)).toThrow(message);
    expect(existsSync(join(root, 'apps'))).toBe(false);
  });
});
