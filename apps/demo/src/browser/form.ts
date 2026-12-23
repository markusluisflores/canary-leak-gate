import type { Wire } from '../wire';
import { makeBody, perform, refererOf, scriptHeaders, urlFor } from './send.js';

type Canary = { type: 'email' | 'phone' | 'sin' | 'postal' | 'name'; value: string };
type Plan = { id: string; ok: true; plan: Wire } | { id: string; ok: false; error: string };
type Result = {
  id: string;
  /** `queued`: an unload send, which goes out only when the page is left. */
  status: 'sent' | 'queued' | 'blocked' | 'unsupported' | 'unplayable' | 'error';
  detail?: string;
};

declare global {
  interface Window {
    /** One result per requested entry, set when the run is done. */
    __demoResults?: Result[];
  }
}

const TYPES = ['email', 'phone', 'sin', 'postal', 'name'] as const;
const entryIds = (new URLSearchParams(location.search).get('entry') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const form = document.querySelector<HTMLFormElement>('#apply')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms)),
  ]);

function canaries(): Canary[] {
  return TYPES.map((type) => ({
    type,
    value: (form.elements.namedItem(type) as HTMLInputElement).value,
  }));
}

/** The Referer is the page's own address: move the address, then let fetch send it whole. */
function prepareReferer(p: Wire): void {
  const referer = refererOf(p.headers);
  if (referer === undefined) return;
  const target = new URL(referer);
  history.pushState(null, '', target.pathname + target.search);
  const meta = document.createElement('meta');
  meta.name = 'referrer';
  meta.content = 'unsafe-url';
  document.head.append(meta);
}

function viaWorker(p: Wire): Promise<void> {
  const sent = new Promise<void>((resolve, reject) => {
    const worker = new Worker('/worker.js', { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ ok: boolean; error?: string }>) => {
      worker.terminate();
      if (e.data.ok) resolve();
      else reject(new Error(e.data.error));
    };
    worker.onerror = () => reject(new Error('worker failed'));
    worker.postMessage(p);
  });
  return withTimeout(sent, 5000);
}

async function viaServiceWorker(p: Wire): Promise<void> {
  const reg = await withTimeout(
    navigator.serviceWorker
      .register('/sw.js', { type: 'module' })
      .then(() => navigator.serviceWorker.ready),
    3000,
  );
  const reply = new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (e: MessageEvent<{ ok: boolean; error?: string }>) =>
      e.data.ok ? resolve() : reject(new Error(e.data.error));
    reg.active?.postMessage(p, [channel.port2]);
  });
  await withTimeout(reply, 5000);
}

function viaWebSocket(p: Wire): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(urlFor(p, 'ws'));
    socket.onopen = () => socket.send(p.bodyText ?? '');
    socket.onclose = () => resolve();
    socket.onerror = () => reject(new Error('websocket failed'));
  });
}

async function viaFetchLater(p: Wire): Promise<Result['status']> {
  const later = (window as unknown as { fetchLater?: (r: Request, o?: object) => unknown })
    .fetchLater;
  if (typeof later !== 'function') return 'unsupported';
  later(new Request(urlFor(p), { method: p.method, headers: p.headers, body: p.bodyText }), {
    activateAfter: 0,
  });
  await sleep(300);
  return 'sent';
}

/**
 * Send as the page is left. A `fetch` with `keepalive` and not the entry's `sendBeacon`, because a
 * beacon cannot carry the header by which the sink record is told apart from any other.
 */
function sendOnLeave(id: string, p: Wire): void {
  window.addEventListener(
    'pagehide',
    () => {
      const init: RequestInit = {
        method: p.method,
        headers: { ...scriptHeaders(p), 'x-demo-entry-id': id },
        keepalive: true,
      };
      const body = makeBody(p);
      if (body !== undefined) init.body = body;
      void fetch(urlFor(p), init);
    },
    { once: true },
  );
}

async function play(p: Plan): Promise<Result> {
  if (!p.ok) return { id: p.id, status: 'unplayable', detail: p.error };
  const w = p.plan;
  try {
    prepareReferer(w);
    switch (w.via) {
      case 'unload':
        sendOnLeave(p.id, w);
        return { id: p.id, status: 'queued' };
      case 'webWorker':
        await viaWorker(w);
        break;
      case 'serviceWorker':
        try {
          await viaServiceWorker(w);
        } catch (err) {
          return { id: p.id, status: 'blocked', detail: String(err) };
        }
        break;
      case 'webSocket':
        await viaWebSocket(w);
        break;
      case 'fetchLater': {
        const s = await viaFetchLater(w);
        if (s !== 'sent') return { id: p.id, status: s };
        break;
      }
      default:
        await perform(w);
    }
    return { id: p.id, status: 'sent' };
  } catch (err) {
    return { id: p.id, status: 'error', detail: String(err) };
  }
}

/** With no entry active the page does what a real form does: it posts to its own API. */
async function submitOwnApi(values: Canary[]): Promise<Result[]> {
  const w: Wire = {
    host: 'api.prequal.localhost',
    method: 'POST',
    path: '/api/applicant',
    headers: { 'content-type': 'application/json' },
    bodyText: JSON.stringify(Object.fromEntries(values.map((c) => [c.type, c.value]))),
    transport: 'fetch',
    bodyType: 'string',
  };
  await perform(w);
  return [];
}

/** Every path ends with `data-state=done`, so a reader waiting on it never hangs. */
async function run(): Promise<Result[]> {
  const values = canaries();
  if (entryIds.length === 0) return submitOwnApi(values);
  const res = await fetch('/__plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries: entryIds, canaries: values }),
  });
  const { plans } = (await res.json()) as { plans: Plan[] };
  // A Referer send moves the page address, so it goes last.
  plans.sort(
    (a, b) =>
      Number(a.ok && refererOf(a.plan.headers) !== undefined) -
      Number(b.ok && refererOf(b.plan.headers) !== undefined),
  );
  const results: Result[] = [];
  for (const plan of plans) results.push(await play(plan));
  return results;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  document.body.dataset['state'] = 'running';
  status.value = 'Sending…';
  let results: Result[];
  try {
    results = await run();
  } catch (err) {
    results = entryIds.map((id) => ({ id, status: 'error' as const, detail: String(err) }));
  }
  window.__demoResults = results;
  status.value = `Done (${results.length} request${results.length === 1 ? '' : 's'} played).`;
  document.body.dataset['state'] = 'done';
});
