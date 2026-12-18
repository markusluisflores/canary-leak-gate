import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { Canary } from '@canary-leak-gate/core';
import { loadCatalogue, type CatalogueEntry } from './catalogue';
import { interpret, InterpretError } from './interpret';
import { Sink } from './sink';
import { APP_HOST, vendorByHost } from './vendors';
import { toWire } from './wire';

export type DemoServer = {
  port: number;
  /** False when the machine has no ::1, so only 127.0.0.1 is served. */
  ipv6: boolean;
  sink: Sink;
  close(): Promise<void>;
};

const here = dirname(fileURLToPath(import.meta.url));
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MAX_BODY = 8 * 1024 * 1024;
const MAX_PLAN_REQUEST = 64 * 1024;
const CANARY_TYPES = new Set(['email', 'phone', 'sin', 'postal', 'name']);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const TEXT_404 =
  'Not found. This is the fake lender "Prequal Lending", a fictional company in a test demo.\n';

class TooLarge extends Error {}

function readBody(req: http.IncomingMessage, cap: number): Promise<Buffer> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > cap) {
        reject(new TooLarge());
        req.resume(); // drain, so the reply can still be sent
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function flatHeaders(h: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h))
    if (v !== undefined) out[k] = Array.isArray(v) ? v.join(', ') : v;
  return out;
}

/**
 * A vendor script answers any origin. A beacon sends credentials, which `*` does not allow, so
 * an Origin header is echoed back, as real vendors do.
 */
function cors(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  return typeof origin === 'string'
    ? {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        vary: 'origin',
      }
    : { 'access-control-allow-origin': '*' };
}

function reply(
  res: http.ServerResponse,
  status: number,
  body: string | Buffer = '',
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}

/** Browser scripts are TypeScript under src/browser; they are served as plain modules. */
const scriptCache = new Map<string, string>();
function browserScript(name: string): string | undefined {
  if (!/^[a-z]+$/.test(name)) return undefined;
  const cached = scriptCache.get(name);
  if (cached !== undefined) return cached;
  const file = join(here, 'browser', `${name}.ts`);
  if (!existsSync(file)) return undefined;
  const out = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  scriptCache.set(name, out);
  return out;
}

/** The first frame of a WebSocket stream, if it is whole. Only single, unfragmented frames. */
function readFrame(
  buf: Buffer,
): { opcode: number; payload: Buffer; size: number } | 'more' | 'bad' {
  if (buf.length < 2) return 'more';
  const opcode = buf[0]! & 0x0f;
  const masked = (buf[1]! & 0x80) !== 0;
  let len = buf[1]! & 0x7f;
  let at = 2;
  if (len === 126) {
    if (buf.length < 4) return 'more';
    len = buf.readUInt16BE(2);
    at = 4;
  } else if (len === 127) {
    if (buf.length < 10) return 'more';
    const big = buf.readBigUInt64BE(2);
    if (big > BigInt(MAX_BODY)) return 'bad';
    len = Number(big);
    at = 10;
  }
  if (len > MAX_BODY || !masked) return 'bad';
  if (buf.length < at + 4 + len) return 'more';
  const mask = buf.subarray(at, at + 4);
  const payload = Buffer.from(buf.subarray(at + 4, at + 4 + len));
  for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i % 4]!;
  return { opcode, payload, size: at + 4 + len };
}

export async function startDemoServer(
  options: { port?: number; entries?: CatalogueEntry[] } = {},
): Promise<DemoServer> {
  const entries = new Map((options.entries ?? loadCatalogue()).map((e) => [e.id, e]));
  const sink = new Sink();
  const page = readFileSync(join(here, 'form.html'));
  let port = 0;

  const hostOf = (req: http.IncomingMessage) => (req.headers.host ?? '').toLowerCase();
  const bareHost = (h: string) => h.replace(/:\d+$/, '').replace(/\.$/, '');
  const isLoopback = (req: http.IncomingMessage) => LOOPBACK.has(req.socket.remoteAddress ?? '');

  /** Connects to loopback with a Host header, because Node cannot resolve *.localhost. */
  function forward(
    targetHost: string,
    basePath: string,
    method: string,
    body: Buffer,
    contentType?: string,
  ) {
    return new Promise<void>((done, fail) => {
      const headers: Record<string, string | number> = {
        host: `${targetHost}:${port}`,
        'content-length': body.length,
      };
      if (contentType) headers['content-type'] = contentType;
      const out = http.request(
        { host: '127.0.0.1', port, method, path: basePath, headers },
        (r) => {
          r.resume();
          r.on('end', done);
        },
      );
      out.on('error', fail);
      out.end(body);
    });
  }

  async function plan(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
      return reply(res, 415, 'content-type must be application/json\n');
    let raw: Buffer;
    try {
      raw = await readBody(req, MAX_PLAN_REQUEST);
    } catch {
      return reply(res, 413, 'too large\n');
    }
    let input: { entries?: unknown; canaries?: unknown };
    try {
      input = JSON.parse(raw.toString('utf8')) as typeof input;
    } catch {
      return reply(res, 400, 'not JSON\n');
    }
    const ids = input.entries;
    const canaries = input.canaries;
    const validCanaries =
      Array.isArray(canaries) &&
      canaries.every(
        (c: unknown): c is Canary =>
          typeof c === 'object' &&
          c !== null &&
          CANARY_TYPES.has((c as Canary).type) &&
          typeof (c as Canary).value === 'string',
      );
    if (!Array.isArray(ids) || !ids.every((i) => typeof i === 'string') || !validCanaries)
      return reply(res, 400, 'expected {entries: string[], canaries: {type, value}[]}\n');
    const plans = ids.map((id: string) => {
      const entry = entries.get(id);
      if (!entry) return { id, ok: false, error: 'unknown entry' };
      try {
        return { id, ok: true, plan: toWire(interpret(entry, canaries as Canary[])) };
      } catch (err) {
        // Any failure is this entry's: one bad entry must not fail the batch.
        return {
          id,
          ok: false,
          error: err instanceof InterpretError ? err.message : `internal error: ${String(err)}`,
        };
      }
    });
    reply(res, 200, JSON.stringify({ plans }), { 'content-type': 'application/json' });
  }

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const hostHeader = hostOf(req);
    const hostname = bareHost(hostHeader);
    const rawUrl = req.url ?? '/';
    const q = rawUrl.indexOf('?');
    const pathname = q < 0 ? rawUrl : rawUrl.slice(0, q);
    const query = new URLSearchParams(q < 0 ? '' : rawUrl.slice(q + 1));
    const method = req.method ?? 'GET';
    const vendor = vendorByHost(hostname);
    const known = vendor !== undefined || hostname === APP_HOST;

    if (!known) return reply(res, 404, TEXT_404, { 'content-type': 'text/plain; charset=utf-8' });

    // Control endpoints: loopback only, and no CORS answer, so no page can read or preflight them.
    if (pathname === '/__received' && method === 'GET') {
      if (!isLoopback(req)) return reply(res, 403, 'loopback only\n');
      const rows = sink.received(query.get('all') === '1' ? undefined : hostname);
      return reply(res, 200, JSON.stringify(rows), {
        'content-type': 'application/json',
        'x-demo-dropped': String(sink.dropped),
      });
    }
    if (pathname === '/__reset') {
      if (method !== 'POST' || !isLoopback(req) || req.headers['x-demo-control'] !== '1')
        return reply(res, method === 'OPTIONS' ? 404 : 403, 'forbidden\n');
      sink.reset();
      return reply(res, 204);
    }

    if (hostname === APP_HOST) {
      if (method === 'GET' && (pathname === '/' || pathname.startsWith('/apply')))
        return reply(res, 200, page, { 'content-type': 'text/html; charset=utf-8' });
      const script = method === 'GET' ? /^\/([a-z]+)\.js$/.exec(pathname) : null;
      const code = script ? browserScript(script[1]!) : undefined;
      if (code !== undefined)
        return reply(res, 200, code, { 'content-type': 'text/javascript; charset=utf-8' });
      if (method === 'POST' && pathname === '/__plan') return plan(req, res);
      return reply(res, 404, TEXT_404, { 'content-type': 'text/plain; charset=utf-8' });
    }

    // A vendor host from here on.
    if (method === 'OPTIONS') {
      const asked = req.headers['access-control-request-headers'];
      return reply(res, 204, '', {
        ...cors(req),
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        ...(typeof asked === 'string' ? { 'access-control-allow-headers': asked } : {}),
        'access-control-max-age': '0',
      });
    }

    let body: Buffer;
    try {
      body = await readBody(req, MAX_BODY);
    } catch (err) {
      if (err instanceof TooLarge) {
        sink.dropped++;
        return reply(res, 413, 'too large\n');
      }
      throw err;
    }
    sink.record({
      host: hostname,
      method,
      url: `http://${hostHeader}${rawUrl}`,
      headers: flatHeaders(req.headers),
      body,
    });

    // The first party relays what the page posts to a vendor host, as a real server would.
    const relay = vendor?.name === 'firstparty' ? /^\/api\/relay\/([^/]+)$/.exec(pathname) : null;
    if (relay) {
      const target = vendorByHost(relay[1]!);
      if (!target || target.name === 'firstparty')
        return reply(res, 404, TEXT_404, { 'content-type': 'text/plain; charset=utf-8' });
      await forward(target.host, target.basePath, method, body, req.headers['content-type']);
      return reply(res, 204, '', cors(req));
    }

    if ((req.headers['sec-fetch-dest'] ?? '') === 'image' && method === 'GET')
      return reply(res, 200, GIF, { ...cors(req), 'content-type': 'image/gif' });
    return reply(res, 204, '', cors(req));
  }

  function upgrade(req: http.IncomingMessage, socket: Duplex): void {
    const hostHeader = hostOf(req);
    const vendor = vendorByHost(bareHost(hostHeader));
    const key = req.headers['sec-websocket-key'];
    if (!vendor || typeof key !== 'string') {
      socket.end('HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n');
      return;
    }
    const accept = createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`,
    );
    let buf = Buffer.alloc(0);
    let done = false;
    socket.on('data', (chunk: Buffer) => {
      if (done) return; // the browser's own close frame arrives after ours
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const f = readFrame(buf);
        if (f === 'more') return;
        if (f === 'bad') return void socket.destroy();
        buf = buf.subarray(f.size);
        if (f.opcode === 1 || f.opcode === 2) {
          sink.record({
            host: vendor.host,
            method: 'WEBSOCKET',
            url: `ws://${hostHeader}${req.url ?? '/'}`,
            headers: flatHeaders(req.headers),
            body: f.payload,
          });
        } else if (f.opcode !== 8) continue; // ping and pong are skipped
        done = true;
        socket.end(Buffer.from([0x88, 0x00])); // close frame
        return;
      }
    });
    socket.on('error', () => socket.destroy());
  }

  const servers: http.Server[] = [];
  const make = () => {
    const s = http.createServer((req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) reply(res, 500, 'demo server error\n');
        else res.destroy();
      });
    });
    s.on('upgrade', upgrade);
    servers.push(s);
    return s;
  };
  const listen = (s: http.Server, host: string, p: number) =>
    new Promise<void>((ok, fail) => {
      s.once('error', fail);
      s.listen(p, host, () => {
        s.off('error', fail);
        ok();
      });
    });

  const v4 = make();
  await listen(v4, '127.0.0.1', options.port ?? 0);
  port = (v4.address() as { port: number }).port;

  let ipv6 = true;
  try {
    await listen(make(), '::1', port);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EADDRNOTAVAIL' && code !== 'EAFNOSUPPORT') {
      v4.close();
      throw err;
    }
    ipv6 = false;
    servers.pop();
  }

  return {
    port,
    ipv6,
    sink,
    close: () =>
      Promise.all(
        servers.map(
          (s) =>
            new Promise<void>((done) => {
              s.close(() => done());
              s.closeAllConnections();
            }),
        ),
      ).then(() => undefined),
  };
}

// CLI: npm run start -w @canary-leak-gate/demo (port from DEMO_PORT, default 4310)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wanted = Number(process.env['DEMO_PORT'] ?? 4310);
  startDemoServer({ port: wanted }).then(
    (s) => {
      process.stdout.write(
        `Prequal Lending (fictional demo) on http://${APP_HOST}:${s.port}/ (ipv6: ${s.ipv6})\n`,
      );
    },
    (err: unknown) => {
      process.stderr.write(`demo server failed to start: ${String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
