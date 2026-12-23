import type { Browser } from '@playwright/test';
import type { Canary, Policy } from '@canary-leak-gate/core';
import { loadCatalogue, type DemoServer } from '@canary-leak-gate/demo';
import { plant } from './canaries';
import { loadDefaultPolicy, runFlow } from './index';
import { joinRuns, observe, type Load } from './run';

/**
 * The clean traffic of a gate run: one control per vendor, so each vendor receives something that
 * must not be reported. The pre-qualification flow itself is always played too.
 */
export const GATE_GREEN = [
  'control-adpixel-hash-of-decoy-email',
  'control-analytics-sin-one-digit-changed',
  'control-sessionreplay-redacted-sin',
  'control-errorreporter-random-hex',
  'control-aichat-redacted-email',
];

/**
 * The plain flow and then each entry on its own page load, with one set of canaries. Every entry
 * must be known and, for a leak or control, must reach its host: a gate that sent nothing would
 * otherwise pass.
 */
export async function runGate(
  browser: Browser,
  demo: DemoServer,
  entryIds: string[],
  policy: Policy = loadDefaultPolicy(),
) {
  const catalogue = new Map(loadCatalogue().map((e) => [e.id, e]));
  const entries = entryIds.map((id) => {
    const entry = catalogue.get(id);
    if (!entry) throw new Error(`the catalogue has no entry ${id}`);
    return entry;
  });
  const canaries: Canary[] = plant();
  const loads: Load[] = [await runFlow(browser, demo, '', canaries, policy)];
  for (const entry of entries) {
    const run = await runFlow(browser, demo, entry.id, canaries, policy);
    observe(entry, run);
    loads.push({ ...run, entryId: entry.id });
  }
  return { canaries, ...joinRuns(loads) };
}
