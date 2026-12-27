import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, reportFindings, reportRequest, type Violation } from '../src';

const violation: Violation = {
  requestId: 'r1',
  part: 'body',
  partKey: '',
  canaryType: 'email',
  transform: 'typed(email)',
  chain: [{ layer: 'base64', from: [0, 4], to: 'a@b.test' }],
  rawStart: 0,
  rawEnd: 4,
  decodedStart: 0,
  decodedEnd: 8,
  location: 'plain',
  truncated: false,
  rule: null,
};

describe('reportFindings', () => {
  it('writes each decoded string once and points the steps at it', () => {
    const { strings, findings } = reportFindings([
      violation,
      { ...violation, location: 'prompt', messageIndex: 0, role: 'user' },
    ]);
    expect(strings).toEqual(['a@b.test']);
    expect(findings.map((f) => f.decode_chain[0]!.to)).toEqual([0, 0]);
    expect(findings[0]).not.toHaveProperty('message_index');
    expect(findings[1]).toMatchObject({ request_id: 'r1', message_index: 0, role: 'user' });
  });
});

describe('reportRequest', () => {
  const req = {
    id: 'r1',
    host: 'a.localhost',
    method: 'POST',
    url: 'http://a.localhost/',
    headers: {},
    initiator: 'fetch' as const,
  };

  it('keeps the body as scanned and flags one over the cap', () => {
    expect(reportRequest(req)).toEqual({ ...req, truncated: false });
    const long = reportRequest({ ...req, bodyText: 'x'.repeat(MAX_BODY_BYTES + 1), entryId: 'e' });
    expect(long).toMatchObject({ truncated: true, entry_id: 'e' });
    expect(long.body_text).toHaveLength(MAX_BODY_BYTES);
  });
});
