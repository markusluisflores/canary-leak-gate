import { isTruncated, MAX_BODY_BYTES, type RequestRecord } from '@canary-leak-gate/core';
import {
  VENDORS,
  type CatalogueEntry,
  type OutboundRequest,
  type Received,
} from '@canary-leak-gate/demo';

/**
 * Request capture is not trustworthy for this run (exit code 3): something reached a vendor that
 * capture did not see, the sink dropped a request, or a body was longer than `scan` reads. A
 * runner turns this into exit 3; a `PolicyError` stays exit 2.
 */
export class CaptureIncompleteError extends Error {
  override name = 'CaptureIncompleteError';
  readonly exitCode = 3 as const;
}

const keyOf = (method: string, url: string, sha: string) => `${method} ${url} ${sha}`;

/**
 * Compares what the sinks received with what the browser's request events held, by method, URL and
 * the SHA-256 of the body bytes, one captured request per received record (a repeated send needs a
 * repeated capture). Throws when (a) a received record has no matching captured request, (b) the
 * sink dropped requests (`demoDropped`, the `x-demo-dropped` header), or (c) any captured request
 * is longer than `MAX_BODY_BYTES`: `scan` returns nothing for a canary past that cap, so without
 * (c) such a run would exit 0.
 *
 * Not seen by design: a send that never reached the sink leaves nothing to compare, and a request
 * event is not proof of a send (README limits).
 */
export function assertCaptureComplete(
  captured: RequestRecord[],
  received: Received[],
  demoDropped: number,
): void {
  const problems: string[] = [];
  if (demoDropped !== 0)
    problems.push(`the sink dropped ${demoDropped} request(s) (x-demo-dropped is not 0)`);

  const truncated = captured.filter((req) => isTruncated(req));
  if (truncated.length > 0)
    problems.push(
      `${truncated.length} captured request(s) have a body over 1 MiB (${MAX_BODY_BYTES} bytes): ` +
        truncated.map((r) => `${r.method} ${r.host}`).join(', '),
    );

  const pool = new Map<string, number>();
  for (const req of captured) {
    const key = keyOf(req.method, req.url, req.bodySha256 ?? '');
    pool.set(key, (pool.get(key) ?? 0) + 1);
  }
  for (const rec of received) {
    const key = keyOf(rec.method, rec.url, rec.bodySha256);
    const left = pool.get(key) ?? 0;
    if (left > 0) pool.set(key, left - 1);
    else
      problems.push(
        `${rec.method} ${rec.url} reached ${rec.host} (${rec.bodyLength} body bytes) ` +
          'but was not captured',
      );
  }
  if (problems.length > 0)
    throw new CaptureIncompleteError(`capture incomplete: ${problems.join('; ')}`);
}

const pathOf = (url: string): string => {
  const u = new URL(url);
  return u.pathname + u.search;
};

/**
 * The one sink record a declared, uncaptured send produces. Each is identified by entry, host,
 * method and path; only the unload send also carries the entry id in a header, because the other
 * three have no browser request to put one on:
 *
 * - `serverForward`: the first party's onward call. Its host is the entry's `expectedHost`, its
 *   path the vendor's base path (the page's own relay request is captured and stays checked).
 * - `webSocket`: the frame record, method `WEBSOCKET`, on `expectedHost` and the planned path.
 * - `fetchLater`: an ordinary request on `expectedHost` with the planned method and path.
 * - `unload`: a request on `expectedHost` with the planned method and path and the sink's
 *   `entryId` equal to this entry's id (settled decision 3).
 *
 * Gap, stated plainly: for the first three, an ordinary uncaptured send with the same host,
 * method and path is indistinguishable from the declared one. Only one record is removed per
 * declared send, so a second identical record still fails the check; a single stray one in place
 * of the declared send is not caught.
 */
function declaredMatcher(
  entry: CatalogueEntry,
  out: OutboundRequest,
): ((r: Received) => boolean) | undefined {
  const onHost = (r: Received) => r.host === entry.expectedHost;
  switch (entry.via) {
    case 'serverForward': {
      const base = VENDORS.find((v) => v.name === entry.vendor)?.basePath;
      return (r) => onHost(r) && r.method === out.method && pathOf(r.url) === base;
    }
    case 'webSocket':
      return (r) => onHost(r) && r.method === 'WEBSOCKET' && pathOf(r.url) === out.path;
    case 'fetchLater':
      return (r) => onHost(r) && r.method === out.method && pathOf(r.url) === out.path;
    case 'unload':
      return (r) =>
        onHost(r) &&
        r.entryId === entry.id &&
        r.method === out.method &&
        pathOf(r.url) === out.path;
    default:
      return undefined; // every other send is captured and stays checked, a webWorker's too
  }
}

/** `received` without the single record this entry's declared uncaptured send produced. */
export function removeDeclaredSend(
  entry: CatalogueEntry,
  out: OutboundRequest,
  received: Received[],
): Received[] {
  const matches = declaredMatcher(entry, out);
  if (!matches) return received;
  const at = received.findIndex(matches);
  return at < 0 ? received : received.filter((_, i) => i !== at);
}
