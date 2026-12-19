import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Received } from '../src/sink';
import { startDemoServer, type DemoServer } from '../src/server';

type Reply = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };

let demo: DemoServer;
beforeAll(async () => {
  demo = await startDemoServer({ port: 0 });
});
afterAll(async () => {
  await demo.close();
});
beforeEach(() => demo.sink.reset());

/** Node cannot resolve *.localhost here, so connect to loopback and name the host in the header. */
function call(
  host: string,
  method: string,
  path: string,
  body?: Uint8Array | string,
  headers: Record<string, string> = {},
  address = '127.0.0.1',
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: address,
        port: demo.port,
        method,
        path,
        headers: { host: `${host}:${demo.port}`, ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const received = async (host: string, query = ''): Promise<Received[]> =>
  JSON.parse((await call(host, 'GET', `/__received${query}`)).body.toString()) as Received[];

describe('vendor sinks', () => {
  it('returns exactly the bytes it was sent, for every byte value', async () => {
    const bytes = new Uint8Array(256).map((_, i) => i);
    const sent = await call('pixel.adco.localhost', 'POST', '/tr?x=1', bytes, {
      'content-type': 'application/octet-stream',
    });
    expect(sent.status).toBe(204);
    const [rec, ...rest] = await received('pixel.adco.localhost');
    expect(rest).toHaveLength(0);
    expect(Buffer.from(rec!.bodyBase64, 'base64').equals(Buffer.from(bytes))).toBe(true);
    expect(rec!.bodyLength).toBe(256);
    expect(rec!.bodySha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(rec).toMatchObject({
      host: 'pixel.adco.localhost',
      method: 'POST',
      url: `http://pixel.adco.localhost:${demo.port}/tr?x=1`,
    });
    expect(rec!.headers['content-type']).toBe('application/octet-stream');
  });

  it('keeps a 1 MiB random body intact', async () => {
    const body = randomBytes(1024 * 1024);
    await call('replay.sessioncam.localhost', 'POST', '/ingest', body);
    const [rec] = await received('replay.sessioncam.localhost');
    expect(rec!.bodySha256).toBe(createHash('sha256').update(body).digest('hex'));
  });

  it('records per host, and every host with all=1', async () => {
    await call('pixel.adco.localhost', 'GET', '/tr?a=1');
    await call('analytics.metricly.localhost', 'POST', '/collect', 'x');
    expect(await received('pixel.adco.localhost')).toHaveLength(1);
    expect(await received('errors.bugtrail.localhost')).toHaveLength(0);
    expect(await received('app.prequal.localhost', '?all=1')).toHaveLength(2);
  });

  it('answers a preflight with CORS headers and does not record it', async () => {
    const r = await call('analytics.metricly.localhost', 'OPTIONS', '/collect', undefined, {
      origin: `http://app.prequal.localhost:${demo.port}`,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type, x-bugtrail-user',
    });
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-origin']).toBe(
      `http://app.prequal.localhost:${demo.port}`,
    );
    expect(r.headers['access-control-allow-headers']).toBe('content-type, x-bugtrail-user');
    expect(await received('analytics.metricly.localhost')).toHaveLength(0);
  });

  it('echoes the Origin with credentials allowed, which a beacon needs', async () => {
    const origin = `http://app.prequal.localhost:${demo.port}`;
    const r = await call('analytics.metricly.localhost', 'POST', '/collect', 'x', { origin });
    expect(r.headers['access-control-allow-origin']).toBe(origin);
    expect(r.headers['access-control-allow-credentials']).toBe('true');
    const pre = await call('analytics.metricly.localhost', 'OPTIONS', '/collect', undefined, {
      origin,
    });
    expect(pre.headers['access-control-allow-origin']).toBe(origin);
    expect(pre.headers['access-control-allow-credentials']).toBe('true');
  });

  it('returns a gif for an image request and 204 otherwise, with CORS on both', async () => {
    const img = await call('pixel.adco.localhost', 'GET', '/tr?x=1', undefined, {
      accept: 'image/avif,image/webp,*/*',
      'sec-fetch-dest': 'image',
    });
    expect(img.headers['content-type']).toBe('image/gif');
    expect(img.body.subarray(0, 3).toString()).toBe('GIF');
    const other = await call('pixel.adco.localhost', 'POST', '/tr', 'x');
    expect(other.status).toBe(204);
    expect(other.headers['access-control-allow-origin']).toBe('*');
  });

  it('records the entry-id header on the sink record, and only when it is sent', async () => {
    await call('errors.bugtrail.localhost', 'POST', '/e', 'x', {
      'x-demo-entry-id': 'blind-unload-beacon-email',
    });
    await call('errors.bugtrail.localhost', 'POST', '/e', 'y');
    const [withId, without] = await received('errors.bugtrail.localhost');
    expect(withId!.entryId).toBe('blind-unload-beacon-email');
    expect(without).not.toHaveProperty('entryId');
  });

  it('does not record a page load of the fake lender', async () => {
    await call('app.prequal.localhost', 'GET', '/');
    expect(await received('app.prequal.localhost', '?all=1')).toHaveLength(0);
  });

  it('refuses a body over the cap', async () => {
    const r = await call('pixel.adco.localhost', 'POST', '/tr', Buffer.alloc(9 * 1024 * 1024));
    expect(r.status).toBe(413);
    expect(await received('pixel.adco.localhost')).toHaveLength(0);
    const list = await call('pixel.adco.localhost', 'GET', '/__received');
    expect(list.headers['x-demo-dropped']).toBe('1'); // so a completeness check can fail loudly
  });

  it('serves nothing on an unknown host', async () => {
    const r = await call('evil.example', 'GET', '/');
    expect(r.status).toBe(404);
    expect(r.body.toString()).toMatch(/fictional/i);
  });

  it('works on ::1 as well when the machine has it', async () => {
    if (!demo.ipv6) return;
    const r = await call('pixel.adco.localhost', 'POST', '/tr', 'v6', {}, '::1');
    expect(r.status).toBe(204);
    expect(await received('pixel.adco.localhost')).toHaveLength(1);
  });
});

describe('control endpoints', () => {
  it('give no CORS access to a page and need a header to reset', async () => {
    await call('pixel.adco.localhost', 'POST', '/tr', 'x');
    const got = await call('pixel.adco.localhost', 'GET', '/__received');
    expect(got.headers['access-control-allow-origin']).toBeUndefined();
    const pre = await call('pixel.adco.localhost', 'OPTIONS', '/__reset', undefined, {
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-demo-control',
    });
    expect(pre.status).toBe(404);
    expect((await call('pixel.adco.localhost', 'POST', '/__reset')).status).toBe(403);
    expect(await received('pixel.adco.localhost')).toHaveLength(1);
    expect(
      (await call('pixel.adco.localhost', 'POST', '/__reset', undefined, { 'x-demo-control': '1' }))
        .status,
    ).toBe(204);
    expect(await received('pixel.adco.localhost')).toHaveLength(0);
  });
});

describe('the fake lender page', () => {
  it('serves the form, branded fictional, at / and under /apply', async () => {
    for (const path of ['/', '/?entry=leak-x', '/apply/step-2?email=a%40b.test']) {
      const r = await call('app.prequal.localhost', 'GET', path);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toMatch(/text\/html/);
      const html = r.body.toString();
      expect(html).toMatch(/fictional/i);
      expect(html).toContain('<form');
      expect(html).toContain('/form.js');
    }
  });

  it('serves its scripts as plain JavaScript modules', async () => {
    for (const name of ['form', 'send', 'worker', 'sw']) {
      const r = await call('app.prequal.localhost', 'GET', `/${name}.js`);
      expect(r.status, name).toBe(200);
      expect(r.headers['content-type']).toMatch(/javascript/);
      expect(r.body.toString()).not.toMatch(/\bimport type\b|: Wire\b/);
    }
    expect((await call('app.prequal.localhost', 'GET', '/nope.js')).status).toBe(404);
    expect((await call('app.prequal.localhost', 'GET', '/..%2fserver.js')).status).toBe(404);
  });

  it('turns an entry id and typed canaries into a plan', async () => {
    const canaries = [{ type: 'email', value: 'A@B.Test' }];
    const r = await call(
      'app.prequal.localhost',
      'POST',
      '/__plan',
      JSON.stringify({ entries: ['leak-adpixel-meta-udem-image', 'nope'], canaries }),
      { 'content-type': 'application/json' },
    );
    expect(r.status).toBe(200);
    const { plans } = JSON.parse(r.body.toString()) as {
      plans: { id: string; ok: boolean; plan?: { host: string; path: string }; error?: string }[];
    };
    expect(plans[0]).toMatchObject({ id: 'leak-adpixel-meta-udem-image', ok: true });
    expect(plans[0]!.plan!.host).toBe('pixel.adco.localhost');
    expect(plans[0]!.plan!.path).toBe(
      `/tr?ud%5Bem%5D=${createHash('sha256').update('a@b.test').digest('hex')}`,
    );
    expect(plans[1]).toMatchObject({ id: 'nope', ok: false });
  });

  it('reports an entry it cannot play instead of failing the request', async () => {
    const r = await call(
      'app.prequal.localhost',
      'POST',
      '/__plan',
      JSON.stringify({
        entries: ['unrealisable-cookie-email'],
        canaries: [{ type: 'email', value: 'A@B.Test' }],
      }),
      { 'content-type': 'application/json' },
    );
    const { plans } = JSON.parse(r.body.toString()) as { plans: { ok: boolean; error?: string }[] };
    expect(plans[0]!.ok).toBe(false);
    expect(plans[0]!.error).toMatch(/cookie/);
  });

  it('fails one entry, not the batch, when its canary cannot be encoded', async () => {
    const r = await call(
      'app.prequal.localhost',
      'POST',
      '/__plan',
      // a lone surrogate, as JSON text: parsing gives a string encodeURIComponent rejects
      '{"entries":["leak-analytics-postal-plain-query","leak-adpixel-meta-udem-image"],' +
        '"canaries":[{"type":"postal","value":"T2P \\ud800"},{"type":"email","value":"A@B.Test"}]}',
      { 'content-type': 'application/json' },
    );
    expect(r.status).toBe(200);
    const { plans } = JSON.parse(r.body.toString()) as { plans: { ok: boolean }[] };
    expect(plans.map((p) => p.ok)).toEqual([false, true]);
  });

  it('rejects a malformed or oversized plan request', async () => {
    const post = (b: string | Buffer) =>
      call('app.prequal.localhost', 'POST', '/__plan', b, { 'content-type': 'application/json' });
    expect((await post('not json')).status).toBe(400);
    expect((await post('{"entries":"x","canaries":[]}')).status).toBe(400);
    expect((await post('{"entries":[],"canaries":[{"type":"shoe","value":"x"}]}')).status).toBe(
      400,
    );
    expect((await post(Buffer.alloc(200_000, 32))).status).toBe(413);
    expect((await call('app.prequal.localhost', 'POST', '/__plan', '{}')).status).toBe(415);
  });
});

describe('server-side forwarding', () => {
  it('forwards a first-party post to a vendor host, with the same bytes', async () => {
    const body = JSON.stringify({ traits: { email: 'x@y.test' } });
    const r = await call(
      'api.prequal.localhost',
      'POST',
      '/api/relay/analytics.metricly.localhost',
      body,
      { 'content-type': 'application/json' },
    );
    expect(r.status).toBe(204);
    const first = await received('api.prequal.localhost');
    const vendor = await received('analytics.metricly.localhost');
    expect(first).toHaveLength(1);
    expect(vendor).toHaveLength(1);
    expect(Buffer.from(vendor[0]!.bodyBase64, 'base64').toString()).toBe(body);
    expect(vendor[0]!.headers['content-type']).toBe('application/json');
  });

  it('forwards only to a vendor host', async () => {
    const r = await call('api.prequal.localhost', 'POST', '/api/relay/example.com', 'x');
    expect(r.status).toBe(404);
    const self = await call(
      'api.prequal.localhost',
      'POST',
      '/api/relay/app.prequal.localhost',
      'x',
    );
    expect(self.status).toBe(404);
  });
});

const wsKey = randomBytes(16).toString('base64');

/** A masked client text frame, as a browser sends it. */
function frame(text: string): Buffer {
  const payload = Buffer.from(text);
  const mask = randomBytes(4);
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([header, mask, payload.map((b, i) => b ^ mask[i % 4]!)]);
}

describe('WebSocket sink', () => {
  it('completes the handshake, records the frame and closes', async () => {
    const text = 'x'.repeat(300) + '{"data":{"text":"T2P 1J9"}}';
    const closed = await new Promise<Buffer>((resolve, reject) => {
      const socket = net.connect(demo.port, '127.0.0.1', () => {
        socket.write(
          [
            'GET /ingest HTTP/1.1',
            `Host: replay.sessioncam.localhost:${demo.port}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            '',
            '',
          ].join('\r\n'),
        );
        socket.once('data', (head) => {
          expect(head.toString()).toContain('101 Switching Protocols');
          expect(head.toString()).toContain(
            createHash('sha1')
              .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
              .digest('base64'),
          );
          socket.write(frame(text));
        });
      });
      const chunks: Buffer[] = [];
      socket.on('data', (c: Buffer) => chunks.push(c));
      socket.on('close', () => resolve(Buffer.concat(chunks)));
      socket.on('error', reject);
    });
    expect(closed.length).toBeGreaterThan(0);
    const [rec] = await received('replay.sessioncam.localhost');
    expect(rec).toMatchObject({
      method: 'WEBSOCKET',
      url: `ws://replay.sessioncam.localhost:${demo.port}/ingest`,
    });
    expect(Buffer.from(rec!.bodyBase64, 'base64').toString()).toBe(text);
  });

  it('refuses an upgrade on the fake lender host', async () => {
    const status = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(demo.port, '127.0.0.1', () =>
        socket.write(
          `GET / HTTP/1.1\r\nHost: app.prequal.localhost:${demo.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${wsKey}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
        ),
      );
      socket.once('data', (d) => resolve(d.toString().split('\r\n')[0]!));
      socket.on('error', reject);
    });
    expect(status).toContain('404');
  });
});
