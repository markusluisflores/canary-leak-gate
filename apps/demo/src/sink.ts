import { createHash } from 'node:crypto';

/** One request a vendor host received, as the sink saw it. */
export type Received = {
  host: string;
  method: string;
  /** Full URL as the browser sent it, port included. */
  url: string;
  bodySha256: string;
  bodyLength: number;
  /** Plan addition, so a test can compare bytes and not only a hash. */
  bodyBase64: string;
  headers: Record<string, string>;
  /** The `x-demo-entry-id` header, when the request carried one. */
  entryId?: string;
};

/**
 * A page script puts the catalogue entry's id in this header on a send that request capture
 * cannot see (an unload send), so the completeness check can exempt that one record by id.
 */
export const ENTRY_ID_HEADER = 'x-demo-entry-id';

const MAX_RECORDS = 5000;

/** Ground truth for the completeness check: every request that reached a vendor host. */
export class Sink {
  private records: Received[] = [];
  /** Requests the sink could not keep. A completeness check must fail when this is not 0. */
  dropped = 0;

  record(r: {
    host: string;
    method: string;
    url: string;
    headers: Record<string, string>;
    body: Uint8Array;
  }): void {
    if (this.records.length >= MAX_RECORDS) {
      this.dropped++;
      return;
    }
    const entryId = r.headers[ENTRY_ID_HEADER];
    this.records.push({
      host: r.host,
      method: r.method,
      url: r.url,
      bodySha256: createHash('sha256').update(r.body).digest('hex'),
      bodyLength: r.body.length,
      bodyBase64: Buffer.from(r.body).toString('base64'),
      headers: r.headers,
      ...(entryId !== undefined ? { entryId } : {}),
    });
  }

  /** Records for one host, or all of them. */
  received(host?: string): Received[] {
    return this.records.filter((r) => host === undefined || r.host === host);
  }

  reset(): void {
    this.records = [];
    this.dropped = 0;
  }
}
