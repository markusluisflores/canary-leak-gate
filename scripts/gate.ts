// The gate: plays the demo flow under capture and exits 0 (clean), 1 (violations), 2 (policy or
// input invalid) or 3 (capture incomplete or internal error). Writes `findings.json` to GATE_OUT
// (default `gate-results/`), the job summary and the annotations.
// GATE_LEAKS (default `gate-leaks.json`) lists the catalogue entries to turn on.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { exitCode, type ExitCode } from '../packages/core/src';
import { startDemoServer } from '../apps/demo/src';
import {
  exitCodeOfError,
  loadDefaultPolicy,
  runMeta,
  toAnnotations,
  toFindingsJson,
  toJobSummary,
  validateFindings,
} from '../packages/fixture/src';
import { GATE_GREEN, runGate } from '../packages/fixture/src/gate';

/** An error nobody caught must not leave Node's exit 1, which reads as violations. */
process.on('uncaughtException', (err) => {
  process.stderr.write(`${String(err)}\n`);
  process.exit(3);
});

function readLeaks(path: string): string[] | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(value) && value.every((id) => typeof id === 'string') ? value : undefined;
  } catch {
    return undefined;
  }
}

async function gate(): Promise<ExitCode> {
  const path = process.env['GATE_LEAKS'] ?? 'gate-leaks.json';
  const leaks = readLeaks(path);
  if (!leaks) {
    process.stderr.write(`${path}: must be a JSON list of catalogue entry ids\n`);
    return 2;
  }
  const policy = loadDefaultPolicy();
  const demo = await startDemoServer({ port: 0 });
  const browser = await chromium.launch();
  try {
    const run = await runGate(browser, demo, [...GATE_GREEN, ...leaks], policy);
    const json = toFindingsJson({
      ...runMeta(process.env),
      browser: `chromium ${browser.version()}`,
      policy,
      ...run,
    });
    const problems = validateFindings(json);
    if (problems.length) throw new Error(`findings JSON is invalid: ${problems.join('; ')}`);

    const out = process.env['GATE_OUT'] ?? 'gate-results';
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'findings.json'), JSON.stringify(json));
    const summary = toJobSummary(json);
    const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
    if (summaryFile) appendFileSync(summaryFile, summary);
    process.stdout.write([...toAnnotations(json), summary].join('\n') + '\n');

    return exitCode({
      violations: run.violations.length,
      policyInvalid: false,
      captureIncomplete: false,
    });
  } finally {
    await browser.close();
    await demo.close();
  }
}

gate().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exitCode = exitCodeOfError(err);
  },
);
