import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { RequestRecord } from '@canary-leak-gate/core';
import { interpret, loadCatalogue, type Received } from '@canary-leak-gate/demo';
import { plant } from '../src/canaries';
import {
  assertCaptureComplete,
  CaptureIncompleteError,
  removeDeclaredSend,
} from '../src/completeness';

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const PORT = 4310;

function captured(url: string, method = 'POST', body = ''): RequestRecord {
  const bytes = new TextEncoder().encode(body);
  return {
    id: `c-${url}`,
    host: new URL(url).hostname,
    method,
    url,
    headers: {},
    bodyBytes: bytes,
    bodySha256: sha(bytes),
    initiator: 'fetch',
  };
}
function rec(url: string, method = 'POST', body = '', extra: Partial<Received> = {}): Received {
  return {
    host: new URL(url).hostname,
    method,
    url,
    bodySha256: sha(body),
    bodyLength: body.length,
    bodyBase64: Buffer.from(body).toString('base64'),
    headers: {},
    ...extra,
  };
}

const URL_A = `http://pixel.adco.localhost:${PORT}/tr?x=1`;

describe('assertCaptureComplete', () => {
  it('passes when every received record has a captured request with the same bytes', () => {
    expect(() =>
      assertCaptureComplete([captured(URL_A, 'POST', 'abc')], [rec(URL_A, 'POST', 'abc')], 0),
    ).not.toThrow();
  });

  it('fails when a received record has no captured request (route not installed)', () => {
    expect(() => assertCaptureComplete([], [rec(URL_A, 'POST', 'abc')], 0)).toThrow(
      CaptureIncompleteError,
    );
  });

  it('fails when the captured body differs from what the sink received', () => {
    expect(() =>
      assertCaptureComplete([captured(URL_A, 'POST', 'abd')], [rec(URL_A, 'POST', 'abc')], 0),
    ).toThrow(/pixel\.adco\.localhost/);
  });

  it('fails when the sink dropped a request (x-demo-dropped is not 0)', () => {
    expect(() => assertCaptureComplete([], [], 1)).toThrow(/x-demo-dropped/);
  });

  it('counts a repeated send: two received need two captured', () => {
    const one = [captured(URL_A, 'POST', 'abc')];
    const two = [rec(URL_A, 'POST', 'abc'), rec(URL_A, 'POST', 'abc')];
    expect(() => assertCaptureComplete(one, two, 0)).toThrow(CaptureIncompleteError);
  });

  it('fails for a body of 1 MiB plus 10 bytes, with the canary in the last 10 bytes', () => {
    const big = captured(URL_A, 'POST', `${'x'.repeat(1024 * 1024)}0123456789`);
    expect(() => assertCaptureComplete([big], [], 0)).toThrow(/1 MiB/);
  });

  it('checks every captured request for truncation, not only the first', () => {
    const big = captured(URL_A, 'POST', 'y'.repeat(1024 * 1024 + 1));
    const small = captured(`http://app.prequal.localhost:${PORT}/x`, 'GET');
    expect(() => assertCaptureComplete([small, small, big], [], 0)).toThrow(CaptureIncompleteError);
  });

  it('carries exit-code-3 semantics', () => {
    try {
      assertCaptureComplete([], [], 2);
    } catch (e) {
      expect((e as CaptureIncompleteError).exitCode).toBe(3);
    }
  });
});

describe('removeDeclaredSend: the four sends request capture cannot hold', () => {
  const entries = loadCatalogue();
  const byVia = (via: string) => entries.find((e) => e.via === via)!;
  const canaries = plant();

  /** The record the sink would hold for one declared send, as the demo server writes it. */
  function sinkRecordFor(via: string): { entry: (typeof entries)[number]; r: Received } {
    const entry = byVia(via);
    const out = interpret(entry, canaries);
    if (via === 'serverForward') {
      // the first party's onward forward goes to the vendor's base path with no browser headers
      const base = out.path.replace(/^\/api\/relay\/[^/]+/, '');
      return {
        entry,
        r: rec(`http://${entry.expectedHost}:${PORT}${base || '/collect'}`, out.method, ''),
      };
    }
    const scheme = via === 'webSocket' ? 'ws' : 'http';
    return {
      entry,
      r: rec(
        `${scheme}://${entry.expectedHost}:${PORT}${out.path}`,
        via === 'webSocket' ? 'WEBSOCKET' : out.method,
        '',
        via === 'unload' ? { entryId: entry.id } : {},
      ),
    };
  }

  for (const via of ['webSocket', 'fetchLater', 'unload'] as const) {
    it(`removes the one ${via} record by entry id, path and method`, () => {
      const { entry, r } = sinkRecordFor(via);
      const out = interpret(entry, canaries);
      const other = rec(`http://${entry.expectedHost}:${PORT}/other`, 'POST', 'z');
      expect(removeDeclaredSend(entry, out, [other, r])).toEqual([other]);
    });

    it(`leaves a second identical ${via} record in place: only one send is declared`, () => {
      const { entry, r } = sinkRecordFor(via);
      const out = interpret(entry, canaries);
      expect(removeDeclaredSend(entry, out, [r, { ...r }])).toHaveLength(1);
    });
  }

  it('removes the serverForward onward record', () => {
    const entry = byVia('serverForward');
    const out = interpret(entry, canaries);
    const onward = rec(`http://${entry.expectedHost}:${PORT}/collect`, out.method);
    expect(removeDeclaredSend(entry, out, [onward])).toEqual([]);
  });

  it('matches the unload send by its entry-id header and not by host alone', () => {
    const entry = byVia('unload');
    const out = interpret(entry, canaries);
    const plain = rec(`http://${entry.expectedHost}:${PORT}${out.path}`, out.method);
    const wrongId = { ...plain, entryId: 'some-other-entry' };
    const right = { ...plain, entryId: entry.id };
    expect(removeDeclaredSend(entry, out, [plain, wrongId])).toHaveLength(2);
    expect(removeDeclaredSend(entry, out, [plain, right])).toEqual([plain]);
  });

  it('does not touch the records of an entry with no declared uncaptured send', () => {
    const entry = entries.find((e) => e.via === undefined && e.kind === 'leak')!;
    const out = interpret(entry, canaries);
    const r = rec(`http://${entry.expectedHost}:${PORT}${out.path}`, out.method);
    expect(removeDeclaredSend(entry, out, [r])).toEqual([r]);
  });

  it('does not remove a webWorker send: it is captured and stays checked', () => {
    const entry = byVia('webWorker');
    const out = interpret(entry, canaries);
    const r = rec(`http://${entry.expectedHost}:${PORT}${out.path}`, out.method);
    expect(removeDeclaredSend(entry, out, [r])).toEqual([r]);
  });
});
