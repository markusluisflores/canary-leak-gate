// A rehearsal of the hold-out scoring on made-up entries, from the file to the result, so the one
// run on the sealed set exercises nothing for the first time.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { main } from '../../../scripts/verify-holdout';

const ANALYTICS = 'analytics.metricly.localhost';
const base = {
  vendor: 'analytics',
  dataType: 'email',
  transport: 'fetch',
  bodyType: 'none',
  part: 'query',
  partKey: 'em',
  expectedHost: ANALYTICS,
  source: 'invented',
};
const trim = { op: 'trim' };
const lower = { op: 'lowercase' };
const sha256 = { op: 'sha256', args: { render: 'hex' } };

const FAKE = [
  {
    ...base,
    id: 'fake-hashed',
    kind: 'leak',
    category: 'hashed',
    transform: [trim, lower, sha256],
    expected: 'finding',
  },
  // Compressed, so the detector is expected to miss it: the miss must be reported, not thrown.
  {
    ...base,
    id: 'fake-gzip',
    kind: 'leak',
    category: 'encoded',
    bodyType: 'blob',
    part: 'body',
    partKey: '',
    transform: [{ op: 'gzip' }],
    expected: 'finding',
  },
  {
    ...base,
    id: 'fake-decoy',
    kind: 'control',
    category: 'control',
    transform: [{ op: 'decoy' }, trim],
    expected: 'none',
  },
];

/** `main` with its output held back: a made-up score must not read as a real one in the CI log. */
async function quietMain(args: string[]) {
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write] as const;
  let output = '';
  const hold = (chunk: string | Uint8Array) => {
    output += String(chunk);
    return true;
  };
  stdout.write = hold;
  stderr.write = hold;
  try {
    return { code: await main(args), output };
  } finally {
    [stdout.write, stderr.write] = writes;
  }
}

// eslint-disable-next-line no-empty-pattern
test('rehearsal: a made-up hold-out is verified, scored once and recorded', async ({}, info) => {
  // The made-up score must not show up as a score in the CI job summary.
  delete process.env['GITHUB_STEP_SUMMARY'];
  const text = JSON.stringify(FAKE);
  const file = info.outputPath('holdout.yml');
  const hash = info.outputPath('holdout.sha256');
  writeFileSync(file, text);
  writeFileSync(hash, `${createHash('sha256').update(text).digest('hex')}\n`);
  const args = [
    ...['--file', file, '--hash', hash],
    ...['--recorded', info.outputPath('recorded.json')],
    ...['--out', info.outputPath('out')],
  ];

  const first = await quietMain(args);
  expect(first.code, first.output).toBe(0);
  const written = readFileSync(info.outputPath('out', 'holdout-result.json'), 'utf8');
  expect(JSON.parse(written)).toMatchObject({
    recall: { hit: 1, total: 2 },
    by_category: { hashed: { hit: 1, total: 1 }, encoded: { hit: 0, total: 1 } },
    missed: ['fake-gzip'],
    controls: { total: 1, false_positives: [] },
  });

  // A second run into the same place does not replace the first result.
  const second = await quietMain(args);
  expect(second.code, second.output).toBe(1);
  expect(readFileSync(info.outputPath('out', 'holdout-result.json'), 'utf8')).toBe(written);
});
