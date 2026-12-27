// AC8: the core gives byte-identical findings JSON for the catalogue's captured requests in Node
// and in Chromium. The requests are the published catalogue run's, with each body as recorded (a
// binary body is its lossy UTF-8 view, which is what both sides then read).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';
import catalogue from '../../../apps/site/src/data/catalogue.json' with { type: 'json' };
import { findingsJson, type Input } from './differential-entry';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

async function bundle(): Promise<string> {
  const built = (await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      lib: { entry: path('./differential-entry.ts'), formats: ['iife'], name: 'canaryCore' },
    },
  })) as Rolldown.RolldownOutput[];
  return built[0]!.output[0].code;
}

test('catalogue findings JSON from Node and Chromium are byte-identical (AC8)', async ({
  page,
}) => {
  const input = JSON.stringify({
    policy: readFileSync(path('../../../privacy.policy.yml'), 'utf8'),
    canaries: catalogue.canaries.map(({ type, value }) => ({ type, value })),
    requests: catalogue.requests.map(({ id, host, method, url, headers, initiator, ...rest }) => ({
      id,
      host,
      method,
      url,
      headers,
      initiator,
      body: (rest as { body_text?: string }).body_text,
    })),
  } as unknown as Input);
  await page.addScriptTag({ content: await bundle() });
  const inChromium = await page.evaluate(
    (text) =>
      (
        globalThis as unknown as { canaryCore: { findingsJson(i: string): string } }
      ).canaryCore.findingsJson(text),
    input,
  );
  const inNode = findingsJson(input);
  expect((JSON.parse(inNode) as { findings: unknown[] }).findings).toHaveLength(
    catalogue.findings.length,
  );
  expect(Buffer.from(inChromium).equals(Buffer.from(inNode))).toBe(true);
});
