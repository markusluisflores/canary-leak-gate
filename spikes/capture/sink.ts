// Ground truth for the spike: one Node server, reached under several *.localhost names,
// that keeps the exact bytes it received.
import { createHash } from 'node:crypto';
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';

export type Received = {
  id: string;
  host: string;
  method: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
  channel: 'http' | 'websocket';
  remote: string;
  /** The query string as it arrived, with the leading "?". */
  query: string;
  /** True for the server-side forward, which Node sends and no browser does. */
  fromServer: boolean;
};

export type Sink = {
  port: number;
  received: Received[];
  /** Ids of the OPTIONS requests that arrived. */
  preflights: string[];
  wait(id: string, ms?: number): Promise<Received | undefined>;
  close(): Promise<void>;
};

const PAGE = '<!doctype html><meta charset="utf-8"><title>probe</title><p>probe</p>';

// A dedicated worker and a service worker that send what they are told to.
const WORKER = `
onmessage = async (e) => {
  const { url, text, asBlob } = e.data;
  const body = asBlob ? new Blob([text], { type: 'text/plain' }) : text;
  await fetch(url, { method: 'POST', body }).catch(() => {});
  postMessage('done');
};`;

const SERVICE_WORKER = `
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('message', (e) => {
  const { url, text } = e.data;
  e.waitUntil(fetch(url, { method: 'POST', body: text }).then(() => e.source.postMessage('done')));
});`;

// A shared worker, which belongs to no single page.
const SHARED_WORKER = `
onconnect = (e) => {
  const port = e.ports[0];
  port.onmessage = async (message) => {
    const { url, text, asBlob } = message.data;
    const body = asBlob ? new Blob([text], { type: 'text/plain' }) : text;
    await fetch(url, { method: 'POST', body }).catch(() => {});
    port.postMessage('done');
  };
};`;

/** A preflight for this path is refused; the request itself would be answered with CORS. */
export const NO_PREFLIGHT = '/no-preflight';

// The only pages that send cross-origin requests to this server.
const PROBE_HOSTS = [
  'app.prequal.localhost',
  'api.prequal.localhost',
  'replay.sessioncam.localhost',
];

const STATIC: Record<string, [type: string, content: string]> = {
  '/probe.html': ['text/html', PAGE],
  '/next.html': ['text/html', PAGE],
  '/worker.js': ['text/javascript', WORKER],
  '/sw.js': ['text/javascript', SERVICE_WORKER],
  '/shared-worker.js': ['text/javascript', SHARED_WORKER],
};

function cors(req: IncomingMessage, res: ServerResponse, port: number): void {
  // Credentials are allowed only for a known origin, and the value sent back is the list's own.
  const origin = PROBE_HOSTS.map((host) => `http://${host}:${port}`).find(
    (known) => known === req.headers.origin,
  );
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
  }
  res.setHeader(
    'access-control-allow-headers',
    req.headers['access-control-request-headers'] ?? '*',
  );
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
}

/** Payload of one masked client text frame shorter than 64 KiB; enough for the probe. */
function frameText(data: Buffer): string | null {
  if (((data[0] ?? 0) & 0x0f) !== 1) return null;
  let length = (data[1] ?? 0) & 0x7f;
  let offset = 2;
  if (length === 126) {
    length = data.readUInt16BE(2);
    offset = 4;
  }
  const mask = data.subarray(offset, offset + 4);
  const payload = Buffer.from(data.subarray(offset + 4, offset + 4 + length));
  payload.forEach((byte, i) => {
    payload[i] = byte ^ (mask[i % 4] ?? 0);
  });
  return payload.toString('utf8');
}

export async function startSink(): Promise<Sink> {
  const received: Received[] = [];
  const preflights: string[] = [];
  let port = 0;

  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    if (req.method === 'OPTIONS') {
      preflights.push(url.searchParams.get('c') ?? '');
      if (url.pathname === NO_PREFLIGHT) {
        res.writeHead(403).end();
        return;
      }
      cors(req, res, port);
      res.writeHead(204).end();
      return;
    }
    cors(req, res, port);
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const id = url.searchParams.get('c');
      const body = Buffer.concat(chunks);
      if (id) {
        received.push({
          id,
          host: url.hostname,
          method: req.method ?? '',
          headers: req.headers,
          body,
          channel: 'http',
          remote: req.socket.remoteAddress ?? '',
          query: url.search,
          fromServer: req.headers['x-probe-server'] === '1',
        });
      }
      // Server-side forwarding: the first party passes the body on to a vendor. Node does not
      // resolve *.localhost everywhere, so it connects by address and sets the Host header.
      const forwardTo = url.searchParams.get('forward');
      if (forwardTo) {
        const onward = request(
          {
            host: '127.0.0.1',
            port,
            method: 'POST',
            path: `/collect?c=${forwardTo}`,
            headers: { host: `analytics.metricly.localhost:${port}`, 'x-probe-server': '1' },
          },
          (reply) => reply.resume(),
        );
        onward.end(body);
      }
      const page = STATIC[url.pathname];
      res.writeHead(200, {
        'content-type': page?.[0] ?? 'text/plain',
        'cache-control': 'no-store',
      });
      res.end(page?.[1] ?? 'ok');
    });
  };

  // closeAllConnections() does not reach upgraded sockets, so they are tracked here.
  const upgraded = new Set<Duplex>();
  const upgrade = (req: IncomingMessage, socket: Duplex): void => {
    upgraded.add(socket);
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    const accept = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.on('error', () => {});
    socket.on('data', (data: Buffer) => {
      const text = frameText(data);
      if (text === null) return;
      received.push({
        id: url.searchParams.get('c') ?? '',
        host: url.hostname,
        method: 'WS',
        headers: req.headers,
        body: Buffer.from(text),
        channel: 'websocket',
        remote: req.socket.remoteAddress ?? '',
        query: url.search,
        fromServer: false,
      });
    });
  };

  // Loopback only, on both address families: Chromium may try ::1 first for *.localhost.
  const servers = [createServer(handle), createServer(handle)] as const;
  const listen = (server: (typeof servers)[number], host: string, on: number) =>
    new Promise<void>((resolve, reject) => {
      server.on('upgrade', upgrade);
      server.once('error', reject);
      server.listen(on, host, resolve);
    });
  await listen(servers[0], '127.0.0.1', 0);
  const address = servers[0].address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  port = address.port;
  await listen(servers[1], '::1', port);

  return {
    port,
    received,
    preflights,
    async wait(id, ms = 4000) {
      const end = Date.now() + ms;
      for (;;) {
        const hit = received.find((r) => r.id === id);
        if (hit || Date.now() > end) return hit;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
    async close() {
      for (const socket of upgraded) socket.destroy();
      await Promise.all(
        servers.map(
          (server) =>
            new Promise((resolve) => {
              server.closeAllConnections();
              server.close(resolve);
            }),
        ),
      );
    },
  };
}
