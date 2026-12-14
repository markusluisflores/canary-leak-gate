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
import { NO_PREFLIGHT, startSink, type Sink } from './sink';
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

/**
 * The three capture methods, never combined: request events with nothing installed, a
 * pass-through route (which turns interception on), and the init-script wrapper with no route.
 */
type Mode = 'plain' | 'route' | 'wrapper';
const MODES: Mode[] = ['plain', 'route', 'wrapper'];
const MODE_TITLE: Record<Mode, string> = {
  plain: 'plain (no route, no wrapper)',
  route: 'routed (route, no wrapper)',
  wrapper: 'wrapper (init script, no route)',
};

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

async function prepare(context: BrowserContext, mode: Mode, routed: Captured, wrapper: Captured) {
  if (mode === 'route') {
    await context.route('**/*', async (route) => {
      routed.set(idOf(route.request().url()), route.request().postDataBuffer());
      await route.fallback();
    });
  }
  if (mode === 'wrapper') await install(context, wrapper);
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

/** Network.getRequestPostData over a CDP session on the page: what CDP alone could capture. */
async function cdpBodies(context: BrowserContext, page: Page) {
  const bodies: Captured = new Map();
  const jobs: Promise<void>[] = [];
  const session = await context.newCDPSession(page);
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (request.method === 'OPTIONS') return;
    const id = idOf(request.url);
    bodies.set(id, null);
    if (!request.hasPostData) return;
    jobs.push(
      session.send('Network.getRequestPostData', { requestId }).then(
        (reply) => void bodies.set(id, Buffer.from(reply.postData)),
        () => {},
      ),
    );
  });
  await session.send('Network.enable', { maxPostDataSize: 1_000_000 });
  const settle = () => Promise.race([Promise.all(jobs), pause(2000)]);
  return { bodies, settle, detach: () => session.detach() };
}

/** One pass over every body type and API. The plain pass also records a HAR and reads CDP. */
async function matrix(browser: Browser, project: string, mode: Mode) {
  const har = `${OUT}/${project}.har`;
  const context = await browser.newContext({
    serviceWorkers: 'block',
    ...(mode === 'plain' ? { recordHar: { path: har, content: 'embed' as const } } : {}),
  });
  const seen = watch(context);
  const routed: Captured = new Map();
  await prepare(context, mode, routed, seen.wrapper);
  const page = await context.newPage();
  const cdp =
    mode === 'plain' && project === 'chromium' ? await watchCdp(context, page) : undefined;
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
  if (mode === 'plain') {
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
    mode === 'plain'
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
 * Everything the body matrix does not cover. Run once per mode, because both a route and the
 * wrapper change what the request events carry, and sometimes what is sent.
 */
async function extras(browser: Browser, mode: Mode) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const seen = watch(context);
  const routed: Captured = new Map();
  const requests = new Map<string, Request>();
  context.on('request', (r) => requests.set(idOf(r.url()), r));
  await prepare(context, mode, routed, seen.wrapper);
  const page = await context.newPage();
  const rows: Record<string, unknown>[] = [];
  /** What the mode under test captured, and the column that reports it. */
  const source = mode === 'plain' ? seen.events : mode === 'route' ? routed : seen.wrapper;
  const own = (of: (captured: Captured) => string): Record<string, string> =>
    mode === 'plain' ? {} : { [mode]: of(source) };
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
    const id = `header.${mode}.${api}`;
    const url = `${vendor()}/collect?c=${id}`;
    const headers = { 'x-probe-user': marker(id) };
    await page.evaluate(send, { api, kind: 'none', url, text: '', headers } satisfies Send);
    await headerRow(id, `custom header, ${api}`, 'x-probe-user');
  }
  await page.evaluate(() => history.pushState({}, '', '/apply/step-2?email=CANARY-referer'));
  for (const policy of ['unsafe-url', undefined] as const) {
    const id = `referer.${mode}.${policy ?? 'default'}`;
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

  const imageId = `image.${mode}`;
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

  const partRows = rows.splice(0);

  // Body-less sends: is the query the request event saw the one the server received?
  for (const api of ['sendBeacon', 'fetch'] as const) {
    const id = `query.${mode}.${api}`;
    const url = `${vendor()}/collect?c=${id}&e=CANARY-query%40example.test&s=a+b%20c`;
    await page.evaluate(send, { api, kind: 'none', url, text: '' } satisfies Send);
    const truth = await sink.wait(id);
    await pause(300);
    const request = requests.get(id);
    rows.push({
      label: `body-less ${api}, query string`,
      sink: truth ? 'received' : 'not received',
      method: truth?.method ?? '-',
      'sink bytes': truth?.body.length ?? 0,
      'request event': request ? 'yes' : 'no',
      'query equals the sink':
        request && new URL(request.url()).search === truth?.query ? 'yes' : 'no',
    });
  }
  const queryRows = rows.splice(0);

  // A cross-origin fetch that needs a preflight, to a server that refuses it.
  {
    const id = `preflight.${mode}`;
    const outcome = await page.evaluate(send, {
      api: 'fetch',
      kind: 'string',
      url: `${vendor()}${NO_PREFLIGHT}?c=${id}`,
      text: marker(id),
      headers: { 'x-probe-user': marker(id) },
    } satisfies Send);
    const truth = await sink.wait(id, 2000);
    await pause(300);
    rows.push({
      label: 'fetch with a custom header, preflight refused',
      'page fetch': outcome,
      'OPTIONS at the sink': sink.preflights.includes(id) ? 'yes' : 'no',
      'POST at the sink': truth ? 'yes' : 'no',
      'request event': requests.has(id) ? 'yes' : 'no',
      ...(mode === 'route' ? { 'route handler': routed.has(id) ? 'called' : 'not called' } : {}),
    });
  }
  const preflightRows = rows.splice(0);

  const bodyRow = async (id: string, label: string, ms = 3000) => {
    const truth = await sink.wait(id, ms);
    await pause(500);
    const of = (source: Captured) => (truth ? verdict(source.get(id), truth.body) : '-');
    rows.push({
      label,
      sink: truth ? 'received' : 'not received',
      'sink bytes': truth?.body.length ?? 0,
      'captured bytes': source.get(id)?.length ?? 0,
      postDataBuffer: of(seen.events),
      ...own(of),
    });
  };

  // Sends made while the page is going away. Ten tries each: a race, so one success proves nothing.
  const cdp =
    browser.browserType().name() === 'chromium' ? await cdpBodies(context, page) : undefined;
  for (const how of ['beacon-string', 'beacon-blob', 'keepalive-string'] as const) {
    for (const when of ['before-navigation', 'beforeunload', 'pagehide', 'visibilitychange']) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const id = `unload.${mode}.${how}.${when}.${attempt}`;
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
        await cdp?.settle();
        const of = (source: Captured) => (truth ? verdict(source.get(id), truth.body) : '-');
        rows.push({
          label: `${how}, ${when}`,
          sink: truth ? 'received' : 'not received',
          'request event': requests.has(id) ? 'yes' : 'no',
          ...(cdp
            ? {
                'CDP event': cdp.bodies.has(id) ? 'yes' : 'no',
                'CDP getRequestPostData': of(cdp.bodies),
              }
            : {}),
          postDataBuffer: of(seen.events),
          ...own(of),
        });
      }
    }
  }
  await cdp?.detach();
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
    url: `${vendor()}/collect?c=frame.cross-origin.${mode}`,
    text: marker('frame'),
  } satisfies Send);
  await bodyRow(`frame.cross-origin.${mode}`, 'beacon, Blob, cross-origin iframe');

  await open();
  await page.evaluate(
    async ([url, text]) => {
      const blank = document.createElement('iframe');
      document.body.append(blank);
      const theirs = (blank.contentWindow as Window & typeof globalThis).fetch;
      await theirs.call(window, url!, { method: 'POST', body: new Blob([text!]) });
    },
    [`${vendor()}/collect?c=frame.blank.${mode}`, marker('blank')],
  );
  await bodyRow(
    `frame.blank.${mode}`,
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
    [`${vendor()}/collect?c=form.submit.${mode}`, marker('form')],
  );
  await bodyRow(`form.submit.${mode}`, 'form submit (navigation POST)');

  // Large bodies: the design scans up to 1 MB. keepalive and beacons stop at 64 KiB.
  for (const [api, kilobytes] of [
    ['sendBeacon', 60],
    ['fetch', 100],
    ['fetch', 2048],
    ['xhr', 2048],
  ] as const) {
    for (const kind of ['string', 'blob'] as const) {
      const id = `large.${mode}.${api}.${kind}.${kilobytes}`;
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
      const id = `binary.${mode}.${api}.${kind}`;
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
  const upload = `${OUT}-upload-${mode}.txt`;
  writeFileSync(upload, 'CANARY-from-disk');
  for (const shape of ['bare', 'formdata'] as const) {
    const id = `disk.${mode}.${shape}`;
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
  if (mode === 'route') {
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
      'captured bytes': routed.get(id)?.length ?? 0,
      postDataBuffer: verdict(seen.events.get(id), Buffer.from(marker(id))),
      route: routed.has(id) ? 'called' : 'not called',
    });
  }

  await context.close();
  return {
    parts: partRows,
    queries: queryRows,
    preflight: preflightRows,
    unload: unloadRows,
    bodies: rows,
  };
}

/** The five "via" channels of the declared blind spots, and shared workers. */
async function channels(browser: Browser, serviceWorkers: 'block' | 'allow', mode: Mode) {
  const context = await browser.newContext({ serviceWorkers });
  const seen = watch(context);
  const routed: Captured = new Map();
  await prepare(context, mode, routed, seen.wrapper);
  const frames: Captured = new Map();
  context.on('page', (p) =>
    p.on('websocket', (ws) =>
      ws.on('framesent', (f) => frames.set(idOf(ws.url()), Buffer.from(f.payload))),
    ),
  );
  let page = await context.newPage();
  const open = () => page.goto(`${app()}/probe.html`);
  await open();
  const tag = `via.${serviceWorkers}.${mode}`;
  const rows: Record<string, string>[] = [];

  let cdp: Awaited<ReturnType<typeof cdpBodies>> | undefined;
  const row = async (name: string, outcome: string, ms = 3000) => {
    const id = `${tag}.${name}`;
    const truth = await sink.wait(id, ms);
    await pause(400);
    await cdp?.settle();
    const of = (source: Captured) =>
      truth ? (source.has(id) ? verdict(source.get(id), truth.body) : 'not seen') : '-';
    rows.push({
      channel: name,
      outcome,
      sink: truth ? 'received' : 'not received',
      postDataBuffer: of(seen.events),
      ...(mode === 'route' ? { route: of(routed) } : {}),
      ...(mode === 'wrapper' ? { wrapper: of(seen.wrapper) } : {}),
      'websocket framesent': of(frames),
      ...(cdp ? { 'CDP getRequestPostData': of(cdp.bodies) } : {}),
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

  if (browser.browserType().name() === 'chromium') cdp = await cdpBodies(context, page);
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

  await cdp?.detach();
  cdp = undefined;

  for (const asBlob of [false, true]) {
    const name = asBlob ? 'sharedWorker-blob' : 'sharedWorker-string';
    const outcome = await page.evaluate(
      ([target, text, blob]) =>
        new Promise<string>((resolve) => {
          const worker = new SharedWorker('/shared-worker.js');
          setTimeout(() => resolve('no reply'), 4000);
          worker.port.onmessage = () => resolve('sent');
          worker.onerror = () => resolve('error');
          worker.port.postMessage({ url: target, text, asBlob: blob === 'blob' });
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

const CLOSE_SENDS = ['Blob beacon', 'keepalive fetch', 'image', 'plain fetch'] as const;
const TRIES = 20;

/**
 * Sends from page.evaluate and closes the context, at once or after a wait, to see whether the
 * send still leaves. Every try has its own context.
 */
async function closeTiming(browser: Browser) {
  const rows: Record<string, string>[] = [];
  for (const mode of ['plain', 'route'] as const) {
    for (const what of CLOSE_SENDS) {
      for (const wait of [0, 500]) {
        let received = 0;
        let events = 0;
        let early = 0;
        for (let attempt = 0; attempt < TRIES; attempt++) {
          const id = `close.${mode}.${what.replace(' ', '-')}.${wait}.${attempt}`;
          const context = await browser.newContext({ serviceWorkers: 'block' });
          const requested = new Set<string>();
          context.on('request', (r) => requested.add(idOf(r.url())));
          await prepare(context, mode, new Map(), new Map());
          const page = await context.newPage();
          await page.goto(`${app()}/probe.html`);
          await page.evaluate(
            ([url, text, send]) => {
              if (send === 'Blob beacon')
                navigator.sendBeacon(url!, new Blob([text!], { type: 'text/plain' }));
              else if (send === 'image') new Image().src = url!;
              else
                void fetch(url!, {
                  method: 'POST',
                  body: text!,
                  keepalive: send === 'keepalive fetch',
                });
            },
            [`${vendor()}/collect?c=${id}`, marker(id), what],
          );
          if (requested.has(id)) early++;
          if (wait) await pause(wait);
          await context.close();
          if (await sink.wait(id, 2000)) received++;
          if (requested.has(id)) events++;
        }
        rows.push({
          pass: mode === 'route' ? 'routed' : 'plain',
          send: what,
          'context.close()': wait ? `after ${wait} ms` : 'at once',
          'sink received': `${received}/${TRIES}`,
          'request event': `${events}/${TRIES}`,
          'event seen when evaluate returned': `${early}/${TRIES}`,
        });
      }
    }
  }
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
    plain: await matrix(browser, project, 'plain'),
    route: await matrix(browser, project, 'route'),
    wrapper: await matrix(browser, project, 'wrapper'),
  };

  const changed: string[] = [];
  const rows = passes.plain.map((cell, i) => {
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
  for (const mode of MODES) {
    const found = await extras(browser, mode);
    for (const [title, rows] of Object.entries(found))
      sections.push(`## ${title}, ${MODE_TITLE[mode]}`, table(tally(rows)));
  }

  const via: Record<string, Record<string, string>[]> = {};
  for (const serviceWorkers of ['block', 'allow'] as const)
    for (const mode of MODES)
      via[`serviceWorkers ${serviceWorkers}, ${MODE_TITLE[mode]}`] = await channels(
        browser,
        serviceWorkers,
        mode,
      );

  // Which address each browser used. The Node server's own forward is not browser traffic.
  const peers = new Map<string, number>();
  for (const r of sink.received)
    if (!r.fromServer) peers.set(r.remote, (peers.get(r.remote) ?? 0) + 1);

  const report = [
    `# ${project} ${browser.version()}`,
    `Sink peers: ${[...peers].map(([address, n]) => `${address} (${n} requests)`).join(', ')}`,
    `Bytes changed by observing: ${changed.join('; ') || 'none'}`,
    table(rows),
    ...sections,
    ...Object.entries(via).flatMap(([name, viaRows]) => [`## ${name}`, table(viaRows)]),
  ].join('\n\n');
  writeFileSync(`${OUT}-${project}.md`, `${report}\n`);
});

test('close timing', async ({ browser }, info) => {
  const rows = await closeTiming(browser);
  const report = `# ${info.project.name} ${browser.version()}\n\n${table(rows)}\n`;
  writeFileSync(`${OUT}-close-${info.project.name}.md`, report);
});
