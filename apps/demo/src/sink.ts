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
};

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
    this.records.push({
      host: r.host,
      method: r.method,
      url: r.url,
      bodySha256: createHash('sha256').update(r.body).digest('hex'),
      bodyLength: r.body.length,
      bodyBase64: Buffer.from(r.body).toString('base64'),
      headers: r.headers,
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
