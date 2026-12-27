import { readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, type Browser, type Page } from '@playwright/test';
import {
  evaluate,
  loadPolicy,
  PolicyError,
  scan,
  type Canary,
  type Policy,
  type RequestRecord,
  type Violation,
} from '@canary-leak-gate/core';
import {
  APP_HOST,
  interpret,
  loadCatalogue,
  startDemoServer,
  type DemoServer,
  type Received,
} from '@canary-leak-gate/demo';
import { RouteBodyCapture, isLoopbackHost } from './capture';
import { plant } from './canaries';
import { assertCaptureComplete, CaptureIncompleteError, removeDeclaredSend } from './completeness';

export { plant } from './canaries';
export { toAnnotations } from './report/annotations';
export {
  catalogueResult,
  toFindingsJson,
  validateFindings,
  type Observation,
  type RunInput,
} from './report/json';
export { toJobSummary } from './report/summary';
export { RouteBodyCapture, isLoopbackHost, type BodyCapture } from './capture';
export { joinRuns, observe, runMeta, scoreSummary, type Load } from './run';
export { assertCaptureComplete, CaptureIncompleteError, removeDeclaredSend } from './completeness';

/**
 * Time between a flow's last action and closing the context. Closing at once lost every routed
 * Blob beacon, `keepalive` fetch and image in the capture matrix; 500 ms is the only wait tried
 * (idle local sink, one machine). Re-check it on the CI runner.
 */
export const SETTLE_MS = 500;

const here = dirname(fileURLToPath(import.meta.url));
export const POLICY_PATH = join(here, '..', '..', '..', 'privacy.policy.yml');

/** Maps an error to the gate's exit code: a bad policy is 2, anything else is 3 (never Node's 1). */
export function exitCodeOfError(err: unknown): 2 | 3 {
  return err instanceof PolicyError ? 2 : 3;
}

type SinkRead = { received: Received[]; dropped: number };

/** Node cannot resolve `*.localhost`: connect to loopback and name the host in the header. */
function sinkCall(demo: DemoServer, path: string, method = 'GET', control = false) {
  return new Promise<{ body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: demo.port,
        method,
        path,
        headers: {
          host: `${APP_HOST}:${demo.port}`,
          ...(control ? { 'x-demo-control': '1' } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({ body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Reads every host's records with `?all=1`, and `x-demo-dropped`, which is global. */
async function readSink(demo: DemoServer): Promise<SinkRead> {
  const { body, headers } = await sinkCall(demo, '/__received?all=1');
  return {
    received: JSON.parse(body) as Received[],
    dropped: Number(headers['x-demo-dropped'] ?? Number.NaN),
  };
}

export type Finished = {
  captured: RequestRecord[];
  received: Received[];
  /** The sink's `x-demo-dropped`, read before the sink is reset. */
  dropped: number;
  /** URLs to hosts that are not loopback; not every one was blocked (see capture.ts). */
  external: string[];
};

export type OpenCapture = {
  page: Page;
  finish(): Promise<Finished>;
  /** Closes the context without reading anything; safe after `finish`. */
  close(): Promise<void>;
};

/**
 * A fresh context (`serviceWorkers: 'block'`) with capture on and one page. `finish` waits
 * `SETTLE_MS`, lets pending body reads settle, closes the context and reads the sink.
 * `route: false` leaves interception off, to show that completeness then fails.
 */
export async function openCapture(
  browser: Browser,
  demo: DemoServer,
  options: { route?: boolean } = {},
): Promise<OpenCapture> {
  await sinkCall(demo, '/__reset', 'POST', true);
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const capture = new RouteBodyCapture(options);
  await capture.attach(context);
  const page = await context.newPage();
  return {
    page,
    close: () => context.close().catch(() => undefined),
    async finish() {
      await page.waitForTimeout(SETTLE_MS);
      const captured = await capture.stop();
      await context.close();
      const sink = await readSink(demo);
      return {
        captured,
        received: sink.received,
        dropped: sink.dropped,
        external: capture.external(),
      };
    },
  };
}

export type RunResult = {
  requests: RequestRecord[];
  violations: Violation[];
  received: Received[];
  /** What the page reported for the entry: sent, blocked, unplayable, unsupported or error. */
  results: { id: string; status: string; detail?: string }[];
};

export type Judged = Pick<RunResult, 'requests' | 'violations'>;

/**
 * Completeness, then detection. Throws `CaptureIncompleteError` (exit 3) when capture is not
 * whole; the caller maps that and `PolicyError` with `exitCodeOfError`.
 */
export function judge(input: {
  captured: RequestRecord[];
  received: Received[];
  dropped: number;
  external?: string[];
  canaries: Canary[];
  policy: Policy;
  entryId?: string;
}): Judged {
  const { captured, canaries, policy } = input;
  // The route's own record of blocked requests, plus any captured host that is not loopback (a
  // test's own `page.route` that continues a request, or a WebSocket, can bypass the route).
  const external = [
    ...(input.external ?? []),
    ...captured.filter((r) => !isLoopbackHost(r.host)).map((r) => r.url),
  ];
  if (external.length > 0)
    throw new CaptureIncompleteError(
      `capture incomplete: request(s) to a host that is not loopback: ${[...new Set(external)].join(', ')}`,
    );
  let received = input.received;
  if (input.entryId) {
    const entry = loadCatalogue().find((e) => e.id === input.entryId);
    // Only a `via` entry declares a send; `interpret` throws for an entry nothing can send.
    if (entry?.via) received = removeDeclaredSend(entry, interpret(entry, canaries), received);
  }
  assertCaptureComplete(captured, received, input.dropped);
  const violations = captured.flatMap((req) => evaluate(policy, req, scan(req, canaries)));
  return { requests: captured, violations };
}

export function loadDefaultPolicy(): Policy {
  return loadPolicy(readFileSync(POLICY_PATH, 'utf8'));
}

const FIELDS: Record<Canary['type'], string> = {
  email: 'email',
  phone: 'phone',
  sin: 'sin',
  postal: 'postal',
  name: 'name',
};

/**
 * Plays one catalogue entry (or, with an empty id, the plain green flow) through the demo page
 * under capture. See `judge` for what it throws.
 */
export async function runFlow(
  browser: Browser,
  demo: DemoServer,
  entryId: string,
  canaries: Canary[] = plant(),
  policy: Policy = loadDefaultPolicy(),
): Promise<RunResult> {
  const cap = await openCapture(browser, demo);
  const { page } = cap;
  try {
    await page.goto(`http://${APP_HOST}:${demo.port}/${entryId ? `?entry=${entryId}` : ''}`);
    for (const c of canaries) await page.locator(`input[name=${FIELDS[c.type]}]`).fill(c.value);
    await page.getByRole('button', { name: 'Check my eligibility' }).click();
    await page.waitForSelector('body[data-state=done]');
    const results = await page.evaluate(() => window.__demoResults ?? []);
    const failed = results.filter((r) => r.status === 'error');
    if (failed.length > 0)
      throw new CaptureIncompleteError(
        `the page could not play: ${failed.map((r) => `${r.id} (${r.detail ?? 'error'})`).join(', ')}`,
      );
    // An unload send goes out only as the page is left, by a same-origin navigation.
    if (loadCatalogue().find((e) => e.id === entryId)?.via === 'unload')
      await page.goto(`http://${APP_HOST}:${demo.port}/apply/next`);
    const done = await cap.finish();
    const judged = judge({ ...done, canaries, policy, ...(entryId ? { entryId } : {}) });
    return { ...judged, received: done.received, results };
  } finally {
    await cap.close(); // a throw before `finish` must not leave the context open
  }
}

export type CanaryFixture = {
  plant: typeof plant;
  runFlow(entryId: string, canaries?: Canary[]): Promise<RunResult>;
  open(options?: { route?: boolean }): Promise<OpenCapture>;
  demo: DemoServer;
};

/** `test` with a `canary` fixture and one demo server per worker. */
export const test = base.extend<{ canary: CanaryFixture }, { demo: DemoServer }>({
  demo: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const demo = await startDemoServer({ port: 0 });
      await use(demo);
      await demo.close();
    },
    { scope: 'worker' },
  ],
  canary: async ({ browser, demo }, use) => {
    await use({
      plant,
      runFlow: (entryId, canaries) => runFlow(browser, demo, entryId, canaries),
      open: (options) => openCapture(browser, demo, options),
      demo,
    });
  },
});

export { expect } from '@playwright/test';
