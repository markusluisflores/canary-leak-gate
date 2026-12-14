// Runner for the capture matrix. Every cell is compared with the bytes the sink received.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
} from '@playwright/test';
import { send, type Api, type BodyKind, type Send } from './probe';
import { startSink, type Sink } from './sink';
import { captureWrapper, type Wrapped } from './wrapper';

const APIS: Api[] = ['sendBeacon', 'fetch', 'fetchKeepalive', 'xhr'];
const KINDS: BodyKind[] = [
  'string',
  'blob',
  'blobJson',
  'file',
  'arraybuffer',
  'urlsearchparams',
  'formdata',
  'formdataFile',
  'stream',
];
const OUT = 'test-results/capture';

let sink: Sink;
const host = (name: string) => `http://${name}:${sink.port}`;
const app = () => host('app.prequal.localhost');
const vendor = () => host('pixel.adco.localhost');
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const idOf = (url: string) => new URL(url).searchParams.get('c') ?? '';
const marker = (id: string) => `CANARY-${id}`;

/** Multipart boundaries differ between serialisations of the same parts, so they are masked. */
function comparable(body: Buffer): string {
  const text = body.toString('latin1');
  const boundary = /^--([^\r\n]+)\r\n/.exec(text)?.[1];
  return boundary ? text.split(boundary).join('B') : text;
}

function verdict(captured: Buffer | null | undefined, truth: Buffer): string {
  if (!captured?.length) return truth.length ? 'no' : 'yes';
  return comparable(captured) === comparable(truth) ? 'yes' : 'partial';
}

type Captured = Map<string, Buffer | null>;

function watch(context: BrowserContext) {
  const events: Captured = new Map();
  const eventUrls: string[] = [];
  const texts: Captured = new Map();
  const wrapper: Captured = new Map();
  context.on('request', (request) => {
    eventUrls.push(request.url());
    events.set(idOf(request.url()), request.postDataBuffer());
    const text = request.postData();
    texts.set(idOf(request.url()), text === null ? null : Buffer.from(text));
  });
  return { events, texts, eventUrls, wrapper };
}

async function install(context: BrowserContext, wrapper: Captured): Promise<void> {
  await context.exposeBinding('__clgReport', (_source, record: Wrapped) => {
    wrapper.set(idOf(record.url), Buffer.from(record.base64, 'base64'));
  });
  await context.addInitScript(captureWrapper, '__clgReport');
}

async function flush(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __clgFlush?(): unknown }).__clgFlush?.());
}

/** CDP: the event's own fields and the follow-up Network.getRequestPostData call. */
async function watchCdp(context: BrowserContext, page: Page) {
  const inline: Captured = new Map();
  const entries: Captured = new Map();
  const fetched: Captured = new Map();
  const jobs: Promise<void>[] = [];
  const session = await context.newCDPSession(page);
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (request.method === 'OPTIONS') return;
    const id = idOf(request.url);
    inline.set(id, request.postData ? Buffer.from(request.postData) : null);
    const parts = (request.postDataEntries ?? []).map((e) => Buffer.from(e.bytes ?? '', 'base64'));
    entries.set(id, parts.length ? Buffer.concat(parts) : null);
    if (!request.hasPostData) return;
    jobs.push(
      session.send('Network.getRequestPostData', { requestId }).then(
        (reply) => void fetched.set(id, Buffer.from(reply.postData)),
        () => void fetched.set(id, null),
      ),
    );
  });
  await session.send('Network.enable', { maxPostDataSize: 1_000_000 });
  return { inline, entries, fetched, done: () => Promise.all(jobs) };
}

type Cell = {
  api: Api;
  kind: BodyKind;
  outcome: string;
  sent: boolean;
  seen: Record<string, string>;
};

/** One pass over every body type and API. "mode" says which capture method is being exercised. */
async function matrix(browser: Browser, project: string, mode: 'baseline' | 'route' | 'wrapper') {
  const har = `${OUT}/${project}.har`;
  const context = await browser.newContext({
    serviceWorkers: 'block',
    ...(mode === 'baseline' ? { recordHar: { path: har, content: 'embed' as const } } : {}),
  });
  const seen = watch(context);
  const routed: Captured = new Map();
  if (mode === 'route') {
    await context.route('**/*', async (route) => {
      routed.set(idOf(route.request().url()), route.request().postDataBuffer());
      await route.continue();
    });
  }
  if (mode === 'wrapper') await install(context, seen.wrapper);
  const page = await context.newPage();
  const cdp =
    mode === 'baseline' && project === 'chromium' ? await watchCdp(context, page) : undefined;
  await page.goto(`${app()}/probe.html`);

  const truths = new Map<string, Buffer>();
  const outcomes = new Map<string, string>();
  for (const api of APIS) {
    for (const kind of KINDS) {
      const id = `${mode}.${api}.${kind}`;
      const request: Send = { api, kind, url: `${vendor()}/collect?c=${id}`, text: marker(id) };
      outcomes.set(id, await page.evaluate(send, request));
      const truth = await sink.wait(id, outcomes.get(id) === 'sent' ? 4000 : 500);
      if (truth) truths.set(id, truth.body);
    }
  }
  await pause(500);
  if (mode === 'wrapper') await flush(page);
  await cdp?.done();
  await context.close();

  const harBodies: Captured = new Map();
  if (mode === 'baseline') {
    const log = JSON.parse(readFileSync(har, 'utf8')).log as {
      entries: { request: { url: string; method: string; postData?: { text?: string } } }[];
    };
    for (const { request } of log.entries) {
      if (request.method === 'OPTIONS') continue;
      const text = request.postData?.text;
      harBodies.set(idOf(request.url), text ? Buffer.from(text) : null);
    }
  }

  const sources: [string, Captured | undefined][] =
    mode === 'baseline'
      ? [
          ['postDataBuffer', seen.events],
          ['postData', seen.texts],
          ['cdpPostData', cdp?.inline],
          ['cdpEntries', cdp?.entries],
          ['cdpGetRequestPostData', cdp?.fetched],
          ['har', harBodies],
        ]
      : mode === 'route'
        ? [
            ['route', routed],
            ['eventsWhileRouted', seen.events],
          ]
        : [['wrapper', seen.wrapper]];

  return APIS.flatMap((api) =>
    KINDS.map((kind): Cell => {
      const id = `${mode}.${api}.${kind}`;
      const truth = truths.get(id);
      const cell: Cell = { api, kind, outcome: outcomes.get(id)!, sent: !!truth, seen: {} };
      if (truth) {
        for (const [name, source] of sources) {
          if (source) cell.seen[name] = verdict(source.get(id), truth);
        }
        // What the sink got, without the id, so passes can be compared for interference.
        cell.seen.sinkBytes = comparable(truth).split(id).join('ID');
      }
      return cell;
    }),
  );
}

/**
 * Everything the body matrix does not cover. Run twice: with the wrapper and no routing, and
 * with routing and no wrapper, because routing changes what the request events carry.
 */
async function extras(browser: Browser, routing: boolean) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const seen = watch(context);
  const routed: Captured = new Map();
  const requests = new Map<string, Request>();
  context.on('request', (r) => requests.set(idOf(r.url()), r));
  if (routing) {
    await context.route('**/*', async (route) => {
      routed.set(idOf(route.request().url()), route.request().postDataBuffer());
      await route.continue();
    });
  } else {
    await install(context, seen.wrapper);
  }
  const page = await context.newPage();
  const rows: Record<string, unknown>[] = [];
  const open = () => page.goto(`${app()}/probe.html`);
  await open();

  const headerRow = async (id: string, label: string, name: string) => {
    const truth = await sink.wait(id);
    await pause(200);
    const request = requests.get(id);
    const value = String(truth?.headers[name] ?? '');
    const has = (got: string | undefined) => (value && got === value ? 'yes' : 'no');
    rows.push({
      label,
      sink: value ? 'received' : 'not received',
      'headers()': has(request?.headers()[name]),
      'allHeaders()': has((await request?.allHeaders())?.[name]),
      'canary in the value': value.includes('CANARY') ? 'yes' : 'no',
    });
  };

  for (const api of ['fetch', 'fetchKeepalive', 'xhr'] as const) {
    const id = `header.${routing}.${api}`;
    const url = `${vendor()}/collect?c=${id}`;
    const headers = { 'x-probe-user': marker(id) };
    await page.evaluate(send, { api, kind: 'none', url, text: '', headers } satisfies Send);
    await headerRow(id, `custom header, ${api}`, 'x-probe-user');
  }
  await page.evaluate(() => history.pushState({}, '', '/apply/step-2?email=CANARY-referer'));
  for (const policy of ['unsafe-url', undefined] as const) {
    const id = `referer.${routing}.${policy ?? 'default'}`;
    const url = `${vendor()}/collect?c=${id}`;
    await page.evaluate(send, {
      api: 'fetch',
      kind: 'none',
      url,
      text: '',
      ...(policy ? { referrerPolicy: policy } : {}),
    } satisfies Send);
    await headerRow(id, `Referer, referrerPolicy ${policy ?? 'default'}`, 'referer');
  }

  const imageId = `image.${routing}`;
  const image = `${vendor()}/collect/CANARY-path?c=${imageId}&q=CANARY-query`;
  await page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = img.onerror = resolve;
        img.src = src;
      }),
    image,
  );
  await sink.wait(imageId);
  rows.push({
    label: 'image GET, path and query',
    sink: sink.received.some((r) => r.id === imageId) ? 'received' : 'not received',
    'request.url()': seen.eventUrls.includes(image) ? 'yes' : 'no',
  });

  const bodyRow = async (id: string, label: string, ms = 3000) => {
    const truth = await sink.wait(id, ms);
    await pause(500);
    const of = (source: Captured) => (truth ? verdict(source.get(id), truth.body) : '-');
    rows.push({
      label,
      sink: truth ? 'received' : 'not received',
      'sink bytes': truth?.body.length ?? 0,
      'route or wrapper bytes': (routing ? routed : seen.wrapper).get(id)?.length ?? 0,
      postDataBuffer: of(seen.events),
      ...(routing ? { route: of(routed) } : { wrapper: of(seen.wrapper) }),
    });
  };

  const partRows = rows.splice(0);

  // Sends made while the page is going away. Ten tries each: a race, so one success proves nothing.
  const cdpSeen = new Set<string>();
  if (browser.browserType().name() === 'chromium') {
    const session = await context.newCDPSession(page);
    session.on('Network.requestWillBeSent', ({ request }) => cdpSeen.add(idOf(request.url)));
    await session.send('Network.enable');
  }
  for (const how of ['beacon-string', 'beacon-blob', 'keepalive-string'] as const) {
    for (const when of ['before-navigation', 'beforeunload', 'pagehide', 'visibilitychange']) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const id = `unload.${routing}.${how}.${when}.${attempt}`;
        await open();
        await page.evaluate(
          ([url, text, sender, event, next]) => {
            const fire = () => {
              if (sender === 'keepalive-string')
                void fetch(url!, { method: 'POST', body: text!, keepalive: true });
              else if (sender === 'beacon-blob')
                navigator.sendBeacon(url!, new Blob([text!], { type: 'text/plain' }));
              else navigator.sendBeacon(url!, text!);
            };
            if (event === 'before-navigation') {
              fire();
              location.href = next!;
              return;
            }
            const target = event === 'visibilitychange' ? document : window;
            target.addEventListener(event!, fire, { once: true });
            setTimeout(() => (location.href = next!));
          },
          [`${vendor()}/collect?c=${id}`, marker(id), how, when, `${app()}/next.html`],
        );
        await page.waitForURL('**/next.html');
        const truth = await sink.wait(id, 3000);
        await pause(300);
        const of = (source: Captured) => (truth ? verdict(source.get(id), truth.body) : '-');
        rows.push({
          label: `${how}, ${when}`,
          sink: truth ? 'received' : 'not received',
          'request event': requests.has(id) ? 'yes' : 'no',
          ...(cdpSeen.size ? { 'CDP event': cdpSeen.has(id) ? 'yes' : 'no' } : {}),
          postDataBuffer: of(seen.events),
          ...(routing ? { route: of(routed) } : { wrapper: of(seen.wrapper) }),
        });
      }
    }
  }
  const unloadRows = rows.splice(0);

  await open();
  await page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.onload = resolve;
        frame.src = src;
        document.body.append(frame);
      }),
    `${host('replay.sessioncam.localhost')}/probe.html`,
  );
  const frame = page.frames()[1]!;
  await frame.evaluate(send, {
    api: 'sendBeacon',
    kind: 'blob',
    url: `${vendor()}/collect?c=frame.cross-origin.${routing}`,
    text: marker('frame'),
  } satisfies Send);
  await bodyRow(`frame.cross-origin.${routing}`, 'beacon, Blob, cross-origin iframe');

  await open();
  await page.evaluate(
    async ([url, text]) => {
      const blank = document.createElement('iframe');
      document.body.append(blank);
      const theirs = (blank.contentWindow as Window & typeof globalThis).fetch;
      await theirs.call(window, url!, { method: 'POST', body: new Blob([text!]) });
    },
    [`${vendor()}/collect?c=frame.blank.${routing}`, marker('blank')],
  );
  await bodyRow(
    `frame.blank.${routing}`,
    "fetch, Blob, borrowed from a new about:blank iframe's window",
  );

  await open();
  await page.evaluate(
    ([action, text]) => {
      const form = document.createElement('form');
      form.method = 'post';
      form.action = action!;
      const input = document.createElement('input');
      input.name = 'e';
      input.value = text!;
      form.append(input);
      document.body.append(form);
      form.submit();
    },
    [`${vendor()}/collect?c=form.submit.${routing}`, marker('form')],
  );
  await bodyRow(`form.submit.${routing}`, 'form submit (navigation POST)');

  // Large bodies: the design scans up to 1 MB. keepalive and beacons stop at 64 KiB.
  for (const [api, kilobytes] of [
    ['sendBeacon', 60],
    ['fetch', 100],
    ['fetch', 2048],
    ['xhr', 2048],
  ] as const) {
    for (const kind of ['string', 'blob'] as const) {
      const id = `large.${routing}.${api}.${kind}.${kilobytes}`;
      await open();
      const text = marker(id).padEnd(kilobytes * 1024, 'a');
      await page.evaluate(send, {
        api,
        kind,
        url: `${vendor()}/collect?c=${id}`,
        text,
      } satisfies Send);
      await bodyRow(id, `${kilobytes} KiB ${kind} body, ${api}`);
    }
  }

  // Bytes that are not text, as a compressed body would be.
  for (const api of ['sendBeacon', 'fetch'] as const) {
    for (const kind of ['arraybuffer', 'blob'] as const) {
      const id = `binary.${routing}.${api}.${kind}`;
      await open();
      await page.evaluate(
        async ([url, how, type]) => {
          const bytes = new Uint8Array(256).map((_, i) => i);
          const body = type === 'blob' ? new Blob([bytes]) : bytes.buffer;
          if (how === 'sendBeacon') navigator.sendBeacon(url!, body);
          else await fetch(url!, { method: 'POST', body });
        },
        [`${vendor()}/collect?c=${id}`, api, kind],
      );
      await bodyRow(id, `all 256 byte values, ${kind}, ${api}`);
    }
  }

  // A File the user picked from disk, not one built in script.
  const upload = `${OUT}-upload-${routing}.txt`;
  writeFileSync(upload, 'CANARY-from-disk');
  for (const shape of ['bare', 'formdata'] as const) {
    const id = `disk.${routing}.${shape}`;
    await open();
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.type = 'file';
      document.body.append(input);
    });
    await page.setInputFiles('input', upload);
    await page.evaluate(
      async ([url, how]) => {
        const file = document.querySelector('input')!.files![0]!;
        const form = new FormData();
        form.append('e', file);
        await fetch(url!, { method: 'POST', body: how === 'bare' ? file : form });
      },
      [`${vendor()}/collect?c=${id}`, shape],
    );
    await bodyRow(id, `File picked from disk, ${shape}`);
  }

  // A test's own mock, registered on top of the pass-through route, answers the request.
  if (routing) {
    await open();
    const id = 'mocked.by.the.test';
    await page.route(`**/collect?c=${id}`, (route) => route.fulfill({ body: 'mock' }));
    await page.evaluate(send, {
      api: 'fetch',
      kind: 'blob',
      url: `${vendor()}/collect?c=${id}`,
      text: marker(id),
    } satisfies Send);
    rows.push({
      label: "fetch, Blob, fulfilled by the test's own page.route",
      sink: (await sink.wait(id, 500)) ? 'received' : 'not received',
      'sink bytes': 0,
      'route or wrapper bytes': routed.get(id)?.length ?? 0,
      postDataBuffer: verdict(seen.events.get(id), Buffer.from(marker(id))),
      route: routed.has(id) ? 'called' : 'not called',
    });
  }

  await context.close();
  return { parts: partRows, unload: unloadRows, bodies: rows };
}

/** The five "via" channels of the declared blind spots. */
async function channels(browser: Browser, serviceWorkers: 'block' | 'allow', routing: boolean) {
  const context = await browser.newContext({ serviceWorkers });
  const seen = watch(context);
  const routed: Captured = new Map();
  if (routing) {
    await context.route('**/*', async (route) => {
      routed.set(idOf(route.request().url()), route.request().postDataBuffer());
      await route.continue();
    });
  }
  await install(context, seen.wrapper);
  const frames: Captured = new Map();
  context.on('page', (p) =>
    p.on('websocket', (ws) =>
      ws.on('framesent', (f) => frames.set(idOf(ws.url()), Buffer.from(f.payload))),
    ),
  );
  let page = await context.newPage();
  const open = () => page.goto(`${app()}/probe.html`);
  await open();
  const tag = `via.${serviceWorkers}.${routing ? 'routed' : 'plain'}`;
  const rows: Record<string, string>[] = [];

  const row = async (name: string, outcome: string, ms = 3000) => {
    const id = `${tag}.${name}`;
    const truth = await sink.wait(id, ms);
    await pause(400);
    const of = (source: Captured) =>
      truth ? (source.has(id) ? verdict(source.get(id), truth.body) : 'not seen') : '-';
    rows.push({
      channel: name,
      outcome,
      sink: truth ? 'received' : 'not received',
      postDataBuffer: of(seen.events),
      ...(routing ? { route: of(routed) } : {}),
      'websocket framesent': of(frames),
      wrapper: of(seen.wrapper),
    });
  };
  const url = (name: string) => `${vendor()}/collect?c=${tag}.${name}`;

  await page.evaluate(send, {
    api: 'fetch',
    kind: 'string',
    url: `${host('api.prequal.localhost')}/collect?c=${tag}.first&forward=${tag}.serverForward`,
    text: marker('forwarded'),
  } satisfies Send);
  await row('serverForward', 'sent');

  const socket = await page.evaluate(
    ([ws, text]) =>
      new Promise<string>((resolve) => {
        const socket = new WebSocket(ws!);
        socket.onopen = () => {
          socket.send(text!);
          resolve('sent');
        };
        socket.onerror = () => resolve('error');
      }),
    [url('webSocket').replace('http:', 'ws:'), marker('ws')],
  );
  await row('webSocket', socket);

  for (const asBlob of [false, true]) {
    const name = asBlob ? 'webWorker-blob' : 'webWorker-string';
    const outcome = await page.evaluate(
      ([target, text, blob]) =>
        new Promise<string>((resolve) => {
          const worker = new Worker('/worker.js');
          worker.onmessage = () => resolve('sent');
          worker.onerror = () => resolve('error');
          worker.postMessage({ url: target, text, asBlob: blob === 'blob' });
        }),
      [url(name), marker(name), asBlob ? 'blob' : 'string'],
    );
    await row(name, outcome);
  }

  const swOutcome = await page.evaluate(
    async ([target, text]) => {
      const attempt = async () => {
        await navigator.serviceWorker.register('/sw.js');
        const registration = await navigator.serviceWorker.ready;
        const done = new Promise<string>((resolve) => {
          navigator.serviceWorker.onmessage = () => resolve('sent');
        });
        registration.active!.postMessage({ url: target, text });
        return done;
      };
      const timeout = new Promise<string>((resolve) =>
        setTimeout(() => resolve('worker never ready'), 4000),
      );
      return Promise.race([attempt().catch((e: Error) => e.name), timeout]);
    },
    [url('serviceWorker'), marker('sw')],
  );
  await row('serviceWorker', swOutcome, 1000);

  const later = (name: string, activateAfter: number | null) =>
    page.evaluate(
      ([target, text, after]) => {
        const scope = window as unknown as {
          fetchLater?: (url: string, init: object) => unknown;
        };
        if (!scope.fetchLater) return 'unsupported';
        try {
          scope.fetchLater(target!, {
            method: 'POST',
            body: text,
            ...(after ? { activateAfter: Number(after) } : {}),
          });
          return 'queued';
        } catch (e) {
          return (e as Error).name;
        }
      },
      [url(name), marker(name), activateAfter ? String(activateAfter) : ''],
    );

  await open();
  await row('fetchLater-timer', await later('fetchLater-timer', 500), 4000);
  await open();
  const onNavigation = await later('fetchLater-navigation', null);
  await page.goto(`${host('api.prequal.localhost')}/next.html`);
  await row('fetchLater-navigation', onNavigation, 4000);
  await open();
  const onClose = await later('fetchLater-close', null);
  await page.close();
  page = await context.newPage();
  await row('fetchLater-close', onClose, 4000);

  await context.close();
  return rows;
}

const table = (rows: Record<string, unknown>[]): string => {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const line = (cells: unknown[]) => `| ${cells.map((c) => String(c ?? '')).join(' | ')} |`;
  return [
    line(columns),
    line(columns.map(() => '---')),
    ...rows.map((r) => line(columns.map((c) => r[c]))),
  ].join('\n');
};

/** The ten attempts of a race collapse into one row with counts. */
function tally(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const label = String(r.label);
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }
  return [...groups.values()].map((group) => {
    const first = group[0]!;
    if (group.length === 1) return first;
    return Object.fromEntries(
      Object.keys(first).map((key) => {
        if (key === 'label') return [key, first.label];
        const value = key === 'sink' ? 'received' : 'yes';
        if (key.endsWith('bytes')) return [key, first[key]];
        return [key, `${group.filter((r) => r[key] === value).length}/${group.length} ${value}`];
      }),
    );
  });
}

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  sink = await startSink();
});
test.afterAll(() => sink.close());

test('capture matrix', async ({ browser }, info) => {
  const project = info.project.name;
  const passes = {
    baseline: await matrix(browser, project, 'baseline'),
    route: await matrix(browser, project, 'route'),
    wrapper: await matrix(browser, project, 'wrapper'),
  };

  const changed: string[] = [];
  const rows = passes.baseline.map((cell, i) => {
    const routed = passes.route[i]!;
    const wrapped = passes.wrapper[i]!;
    for (const [name, other] of [
      ['route', routed],
      ['wrapper', wrapped],
    ] as const) {
      if (other.outcome !== cell.outcome || other.seen.sinkBytes !== cell.seen.sinkBytes)
        changed.push(`${name}: ${cell.api} ${cell.kind}`);
    }
    const seen: Record<string, string | undefined> = { ...cell.seen };
    delete seen.sinkBytes;
    return {
      api: cell.api,
      body: cell.kind,
      sent: cell.sent ? 'yes' : cell.outcome,
      ...seen,
      route: routed.seen.route,
      eventsWhileRouted: routed.seen.eventsWhileRouted,
      wrapper: wrapped.seen.wrapper,
    };
  });
  // A send the page reports as sent must have reached the sink.
  for (const pass of Object.values(passes))
    for (const cell of pass)
      expect.soft(cell.sent || cell.outcome !== 'sent', `${cell.api} ${cell.kind}`).toBe(true);

  const sections: string[] = [];
  for (const routing of [false, true]) {
    const found = await extras(browser, routing);
    for (const [title, rows] of Object.entries(found))
      sections.push(`## ${title}, ${routing ? 'with' : 'without'} routing`, table(tally(rows)));
  }

  const via: Record<string, Record<string, string>[]> = {};
  for (const serviceWorkers of ['block', 'allow'] as const)
    for (const routing of [false, true])
      via[`serviceWorkers ${serviceWorkers}, ${routing ? 'with' : 'without'} route`] =
        await channels(browser, serviceWorkers, routing);

  const report = [
    `# ${project} ${browser.version()}`,
    `Sink peers: ${[...new Set(sink.received.map((r) => r.remote))].join(', ')}`,
    `Bytes changed by observing: ${changed.join('; ') || 'none'}`,
    table(rows),
    ...sections,
    ...Object.entries(via).flatMap(([name, viaRows]) => [`## ${name}`, table(viaRows)]),
  ].join('\n\n');
  writeFileSync(`${OUT}-${project}.md`, `${report}\n`);
});
