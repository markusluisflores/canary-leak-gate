import { createHash } from 'node:crypto';
import type { BrowserContext, Page, Request } from '@playwright/test';
import type { RequestRecord } from '@canary-leak-gate/core';

/**
 * Where request bodies come from. One interface, so another source (the init-script wrapper kept
 * as spike code, a HAR) can replace the route-based one without touching the fixture.
 */
export interface BodyCapture {
  /** Turn capture on for this context, before any page in it loads. */
  attach(context: BrowserContext): Promise<void>;
  /** Every request seen so far, with its body, once pending reads have settled. */
  stop(): Promise<RequestRecord[]>;
  /** URLs to hosts that are not loopback: requests capture aborts, and others it can only report. */
  external(): string[];
}

/** Hosts a run may talk to: the demo's `*.localhost` names and literal loopback addresses. */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]';
}

function initiatorOf(type: string): RequestRecord['initiator'] {
  switch (type) {
    case 'fetch':
      return 'fetch';
    case 'xhr':
      return 'xhr';
    case 'image':
      return 'image';
    case 'ping':
      return 'beacon';
    default:
      return 'other';
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Headers by lowercase name, repeats joined as HTTP joins them. Not `allHeaders()`: it drops a
 * header named `__proto__`, which would hide a value in it. `Object.fromEntries` keeps it.
 */
async function headersOf(request: Request): Promise<Record<string, string>> {
  const list = await request.headersArray().catch(() => undefined);
  if (!list) return request.headers();
  const values = new Map<string, string[]>();
  for (const { name, value } of list) {
    const key = name.toLowerCase();
    const seen = values.get(key);
    if (seen) seen.push(value);
    else values.set(key, [value]);
  }
  return Object.fromEntries(
    [...values].map(([key, all]) => [key, all.join(key === 'cookie' ? '; ' : ', ')]),
  );
}

/**
 * A WebSocket connection as a request record: the URL the handshake `GET` goes to. `headers` and
 * the body are empty because they are not known, not because none were sent. The method is not the
 * sink's `WEBSOCKET`, which is its record of a frame: a URL must not satisfy completeness for one.
 */
function socketRecord(url: string, id: string): RequestRecord {
  const bytes = new Uint8Array();
  return {
    id,
    host: new URL(url).hostname,
    method: 'GET',
    url,
    headers: {},
    bodyBytes: bytes,
    bodySha256: createHash('sha256').update(bytes).digest('hex'),
    initiator: 'other',
  };
}

/**
 * Capture by a pass-through route plus request events (capture matrix, "Task 8 decision").
 *
 * The route's only job is to turn interception on: in Chromium a `Blob` body is empty in
 * `postDataBuffer()` without it. Bodies are read from `context.on('request')`, never from the
 * route handler (a test's own `page.route` takes priority and the event still carries the body),
 * and never by `route.fetch()` (it sends from Node, which does not resolve `*.localhost`).
 * The one addition to pass-through: a request the route gets for a host that is not loopback is
 * aborted. Not a guarantee: redirects, WebSockets and sends the route never gets are not stopped
 * (docs/limits.md).
 */
export class RouteBodyCapture implements BodyCapture {
  private pending: Promise<RequestRecord>[] = [];
  private blocked: string[] = [];
  private n = 0;

  constructor(private readonly options: { route?: boolean } = {}) {}

  async attach(context: BrowserContext): Promise<void> {
    if (this.options.route !== false) {
      await context.route('**/*', (route) => {
        const url = route.request().url();
        if (!isLoopbackHost(new URL(url).hostname)) {
          this.blocked.push(url);
          return route.abort('blockedbyclient');
        }
        return route.fallback();
      });
    }
    // Neither `context.route` nor the request events see WebSockets: each connection's URL is
    // recorded from the page's `websocket` event, and one to a host that is not loopback also
    // fails the run. Frames are not captured (a declared blind spot), and the event gives no
    // handshake headers or cookies.
    const watch = (page: Page) =>
      page.on('websocket', (ws) => {
        const url = ws.url();
        if (!isLoopbackHost(new URL(url).hostname)) this.blocked.push(url);
        this.pending.push(Promise.resolve(socketRecord(url, `r${++this.n}`)));
      });
    context.pages().forEach(watch);
    context.on('page', watch);
    context.on('request', (request) => {
      this.pending.push(this.read(request, `r${++this.n}`));
    });
  }

  private async read(request: Request, id: string): Promise<RequestRecord> {
    const url = request.url();
    const headers = await headersOf(request);
    const body = request.postDataBuffer();
    const bytes = new Uint8Array(body ?? new Uint8Array());
    let bodyText: string | undefined;
    try {
      bodyText = utf8.decode(bytes);
    } catch {
      bodyText = undefined;
    }
    return {
      id,
      // From the parsed URL, never a page-supplied Host header: `evaluate` judges by this host.
      host: new URL(url).hostname,
      method: request.method(),
      url,
      headers,
      bodyBytes: bytes,
      ...(bodyText !== undefined ? { bodyText } : {}),
      bodySha256: createHash('sha256').update(bytes).digest('hex'),
      initiator: initiatorOf(request.resourceType()),
    };
  }

  async stop(): Promise<RequestRecord[]> {
    return Promise.all(this.pending);
  }

  external(): string[] {
    return [...this.blocked];
  }
}
