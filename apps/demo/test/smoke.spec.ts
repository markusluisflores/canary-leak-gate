import { expect, test } from '@playwright/test';
import { interpret, loadCatalogue, startDemoServer, type DemoServer } from '../src';

const CANARIES = [
  { type: 'email', value: 'Canary.X7Q2@Example.Test', field: 'email' },
  { type: 'phone', value: '(403) 555-0142', field: 'phone' },
  { type: 'sin', value: '046 454 286', field: 'sin' },
  { type: 'postal', value: 'T2P 1J9', field: 'postal' },
  { type: 'name', value: 'Quorvalen Tessbrook', field: 'name' },
] as const;

const entries = loadCatalogue();
let demo: DemoServer;

test.describe.configure({ mode: 'serial' });
test.use({ serviceWorkers: 'block' });
test.beforeAll(async () => {
  demo = await startDemoServer({ port: 0 });
});
test.afterAll(async () => {
  await demo.close();
});

async function play(page: import('@playwright/test').Page, query: string) {
  demo.sink.reset();
  await page.goto(`http://app.prequal.localhost:${demo.port}/${query}`);
  for (const c of CANARIES) await page.locator(`input[name=${c.field}]`).fill(c.value);
  await page.getByRole('button', { name: 'Check my eligibility' }).click();
  await page.waitForSelector('body[data-state=done]');
  await page.waitForTimeout(500); // the sink is read after the sends have landed (capture matrix)
  const results = await page.evaluate(() => window.__demoResults ?? []);
  return { results, received: demo.sink.received() };
}

/**
 * A same-origin navigation, which is when an unload entry sends. Waits for at least `expected`
 * records, then settles so that an extra send is still caught.
 */
async function leave(page: import('@playwright/test').Page, expected = 0) {
  await page.goto(`http://app.prequal.localhost:${demo.port}/apply/next`);
  await expect.poll(() => demo.sink.received().length).toBeGreaterThanOrEqual(expected);
  await page.waitForTimeout(500);
  return demo.sink.received();
}

test('the unload entry is sent from pagehide only when its data asks', async ({ page }) => {
  const unload = await play(page, '?entry=blind-unload-beacon-email');
  expect(unload.received).toHaveLength(0);
  const after = await leave(page, 1);
  expect(after.map((r) => [r.host, r.method, r.entryId])).toEqual([
    ['errors.bugtrail.localhost', 'POST', 'blind-unload-beacon-email'],
  ]);

  const ordinary = await play(page, '?entry=leak-analytics-email-beacon-blob');
  expect(ordinary.received).toHaveLength(1);
  expect(ordinary.received[0]!.entryId).toBeUndefined();
  expect(await leave(page)).toHaveLength(1);
});

test('the page itself is branded fictional and posts to its own API when no leak is on', async ({
  page,
}) => {
  await page.goto(`http://app.prequal.localhost:${demo.port}/`);
  await expect(page.getByRole('note')).toContainText('FICTIONAL DEMO');
  const { received } = await play(page, '');
  expect(received.map((r) => r.host)).toEqual(['api.prequal.localhost']);
  expect(received[0]!.method).toBe('POST');
});

for (const entry of entries) {
  test(`one request for ${entry.id}`, async ({ page }) => {
    const played = await play(page, `?entry=${entry.id}`);
    const { results } = played;
    const received = entry.via === 'unload' ? await leave(page, 1) : played.received;
    expect(results).toHaveLength(1);

    if (entry.kind === 'unrealisable' || entry.part === 'cookie') {
      expect(results[0]!.status).toBe('unplayable');
      expect(received).toHaveLength(0);
      return;
    }
    if (entry.via === 'serviceWorker') {
      // The fixture blocks service workers: the entry is not exercised.
      expect(results[0]!.status).toBe('blocked');
      expect(received).toHaveLength(0);
      return;
    }
    expect(results[0]!.status, results[0]!.detail).toBe(entry.via === 'unload' ? 'queued' : 'sent');
    if (entry.via === 'serverForward') {
      expect(received.map((r) => r.host).sort()).toEqual(
        ['api.prequal.localhost', entry.expectedHost].sort(),
      );
      const sent = interpret(
        entry,
        CANARIES.map(({ type, value }) => ({ type, value })),
      );
      for (const r of received)
        expect(Buffer.from(r.bodyBase64, 'base64').toString()).toBe(sent.body);
      return;
    }

    expect(received).toHaveLength(1);
    const [got] = received;
    expect(got!.host).toBe(entry.expectedHost);
    if (entry.via === 'webSocket') {
      expect(got!.method).toBe('WEBSOCKET');
      const frame = interpret(
        entry,
        CANARIES.map(({ type, value }) => ({ type, value })),
      );
      expect(Buffer.from(got!.bodyBase64, 'base64').toString()).toBe(frame.body);
      return;
    }

    // The bytes the page sent are the bytes the interpreter planned.
    const want = interpret(
      entry,
      CANARIES.map(({ type, value }) => ({ type, value })),
    );
    expect(got!.method).toBe(want.method);
    const body = Buffer.from(got!.bodyBase64, 'base64');
    if (typeof want.body === 'string' && entry.bodyType === 'formdata')
      expect(body.toString()).toContain(want.body);
    else if (want.body !== undefined) expect(body.equals(Buffer.from(want.body))).toBe(true);
    else expect(body).toHaveLength(0);

    if (entry.part === 'query' || entry.part === 'path')
      expect(got!.url).toBe(`http://${want.host}:${demo.port}${want.path}`);
    if (entry.part === 'header' && entry.partKey.toLowerCase() === 'referer')
      expect(got!.headers['referer']).toBe(
        `http://app.prequal.localhost:${demo.port}${new URL(want.headers['referer']!).pathname}${new URL(want.headers['referer']!).search}`,
      );
    else if (entry.part === 'header')
      expect(got!.headers[entry.partKey.toLowerCase()]).toBe(want.headers[entry.partKey]);
  });
}
