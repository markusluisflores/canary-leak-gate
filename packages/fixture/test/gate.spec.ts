import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FindingsJson } from '@canary-leak-gate/core';
import { expect, loadDefaultPolicy, test, toFindingsJson, validateFindings } from '../src';
import { GATE_GREEN, runGate } from '../src/gate';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

test('green gate run has 0 violations (AC2)', async ({ browser, canary }) => {
  const run = await runGate(browser, canary.demo, GATE_GREEN);
  expect(run.violations).toEqual([]);
  // Every vendor got traffic, so "clean" is not just "nothing was sent".
  expect([...new Set(run.requests.map((r) => r.host))].sort()).toEqual(
    expect.arrayContaining([
      'analytics.metricly.localhost',
      'chat.helpbot.localhost',
      'errors.bugtrail.localhost',
      'pixel.adco.localhost',
      'replay.sessioncam.localhost',
    ]),
  );
});

test('a gate run with a leak turned on has violations and valid findings JSON', async ({
  browser,
  canary,
}) => {
  const run = await runGate(browser, canary.demo, [
    ...GATE_GREEN,
    'leak-adpixel-google-hashed-email',
  ]);
  expect(run.violations.length).toBeGreaterThan(0);
  const json = toFindingsJson({
    runId: 'spec',
    gitSha: 'spec',
    ciRunUrl: '',
    startedAt: new Date().toISOString(),
    browser: 'chromium',
    policy: loadDefaultPolicy(),
    ...run,
  });
  expect(validateFindings(json)).toEqual([]);
});

test('the gate refuses an entry id it does not know', async ({ browser, canary }) => {
  await expect(runGate(browser, canary.demo, ['no-such-entry'])).rejects.toThrow(/no-such-entry/);
});

test('runFlow leaves the page for an unload entry and the run passes completeness', async ({
  canary,
}, testInfo) => {
  const id = 'blind-unload-beacon-email';
  const run = await canary.runFlow(id);
  expect(run.results[0]?.status).toBe('queued');
  expect(run.requests.some((r) => r.url.endsWith('/apply/next'))).toBe(true);
  // Measured under the fixture's route (Chromium 160): this send needs a preflight and never
  // arrives. The smoke spec shows it arrives without the route, and the exemption is unit-tested.
  const got = run.received.filter((r) => r.entryId === id).length;
  testInfo.annotations.push({ type: 'unload routed', description: `${got}` });
});

/** The gate as CI runs it: its own process, so its exit code is the gate's. */
function gateCli(
  leaks: string,
  out: string,
  { env = {}, preload = [] }: { env?: Record<string, string>; preload?: string[] } = {},
) {
  const file = join(out, 'leaks.json');
  writeFileSync(file, leaks);
  const imports = ['tsx', ...preload].flatMap((name) => ['--import', name]);
  return spawnSync(process.execPath, [...imports, 'scripts/gate.ts'], {
    cwd: ROOT,
    encoding: 'utf8',
    // A gate that hangs is killed and has no exit status.
    timeout: 30_000,
    env: {
      ...process.env,
      GATE_LEAKS: file,
      GATE_OUT: out,
      GITHUB_STEP_SUMMARY: join(out, 'summary.md'),
      ...env,
    },
  });
}

// eslint-disable-next-line no-empty-pattern
test('the gate script exits 0 when clean, 1 on a leak and 2 on a bad leak list', async ({}, testInfo) => {
  test.slow();
  const dir = (name: string) => {
    const at = testInfo.outputPath(name);
    mkdirSync(at, { recursive: true });
    return at;
  };
  const read = (at: string) =>
    JSON.parse(readFileSync(join(at, 'findings.json'), 'utf8')) as FindingsJson;

  const green = dir('green');
  const clean = gateCli('[]', green);
  expect(clean.status, clean.stderr).toBe(0);
  expect(validateFindings(read(green))).toEqual([]);
  expect(read(green).findings).toEqual([]);
  expect(readFileSync(join(green, 'summary.md'), 'utf8')).toContain('No violations');

  const red = dir('red');
  const leaking = gateCli('["leak-adpixel-google-hashed-email"]', red);
  expect(leaking.status, leaking.stderr).toBe(1);
  expect(leaking.stdout).toContain('::error title=pixel.adco.localhost email ');
  expect(read(red).findings.length).toBeGreaterThan(0);

  const bad = gateCli('{"leaks": 1}', dir('bad'));
  expect(bad.status).toBe(2);
});

// eslint-disable-next-line no-empty-pattern
test('the gate script exits 2 on an entry id the catalogue does not have', async ({}, testInfo) => {
  mkdirSync(testInfo.outputDir, { recursive: true });
  const run = gateCli('["no-such-entry"]', testInfo.outputDir);
  expect(run.status, run.stderr).toBe(2);
  expect(run.stderr).toContain('no-such-entry');
});

// eslint-disable-next-line no-empty-pattern
test('the gate script exits 3 when the browser cannot start', async ({}, testInfo) => {
  test.slow();
  const none = testInfo.outputPath('no-browsers');
  mkdirSync(none, { recursive: true });
  const run = gateCli('[]', testInfo.outputDir, { env: { PLAYWRIGHT_BROWSERS_PATH: none } });
  expect(run.status, run.stderr).toBe(3);
  expect(run.stderr).toContain('browserType.launch');
});

// eslint-disable-next-line no-empty-pattern
test('the gate script exits 3 when a module fails to load', async ({}, testInfo) => {
  const hook = testInfo.outputPath('broken-module.mjs');
  writeFileSync(
    hook,
    `import { registerHooks } from 'node:module';
     registerHooks({
       load(url, context, nextLoad) {
         if (url.endsWith('/report/json.ts')) throw new Error('broken module');
         return nextLoad(url, context);
       },
     });`,
  );
  mkdirSync(testInfo.outputDir, { recursive: true });
  const run = gateCli('[]', testInfo.outputDir, { preload: [pathToFileURL(hook).href] });
  expect(run.status, run.stderr).toBe(3);
  expect(run.stderr).toContain('broken module');
});

test('an entry nothing can send plays and reaches nothing', async ({ canary }) => {
  const run = await canary.runFlow('unrealisable-cookie-email');
  expect(run.results[0]?.status).toBe('unplayable');
  expect(run.violations).toEqual([]);
});
