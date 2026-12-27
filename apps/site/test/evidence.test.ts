import type { FindingsJson } from '@canary-leak-gate/core';
import { describe, expect, it } from 'vitest';
import { cellWord, chainSteps, isBinaryText, sentText } from '../src/evidence';

type Finding = FindingsJson['findings'][number];
type Request = FindingsJson['requests'][number];

const request: Request = {
  id: 'r1',
  host: 'pixel.adco.localhost',
  method: 'POST',
  url: 'http://pixel.adco.localhost/c?em=a%40b.test',
  headers: { 'content-type': 'text/plain' },
  initiator: 'fetch',
  truncated: false,
};

const finding: Finding = {
  request_id: 'r1',
  part: 'query',
  part_key: 'em',
  canary_type: 'email',
  transform: 'typed(email)',
  decode_chain: [{ layer: 'url', from: [3, 13], to: 0 }],
  raw_start: 3,
  raw_end: 13,
  decoded_start: 0,
  decoded_end: 8,
  location: 'plain',
  truncated: false,
  rule: 'pixel.adco.localhost',
};

const run = {
  canaries: [{ type: 'email', value: 'a@b.test', normalised_forms: [] }],
  strings: ['a@b.test'],
} as unknown as FindingsJson;

describe('sentText', () => {
  it('reads a query finding from the URL', () => {
    expect(sentText(request, finding)).toBe('em=a%40b.test');
  });

  it('does not cut a body whose decoded text is over 1 MiB when re-encoded', () => {
    const body_text = `${'�'.repeat(400_000)}a@b.test`;
    expect(sentText({ ...request, body_text }, { ...finding, part: 'body' })).toBe(body_text);
  });
});

describe('chainSteps', () => {
  it('goes from the typed value to the bytes sent', () => {
    const steps = chainSteps(run, request, finding);
    expect(steps.map((s) => s.value)).toEqual(['a@b.test', 'a%40b.test', 'a%40b.test']);
    expect(steps[1]!.label).toContain('URL');
  });

  it('undoes nested layers innermost first, each sliced from its own text', () => {
    const steps = chainSteps(
      { ...run, strings: ['d:YUBiLnRlc3Q=', 'a@b.test'] },
      { ...request, url: 'http://pixel.adco.localhost/c?q=d%3AYUBiLnRlc3Q%3D&v=1' },
      {
        ...finding,
        part_key: 'q',
        decode_chain: [
          { layer: 'url', from: [2, 20], to: 0 },
          { layer: 'base64', from: [2, 14], to: 1 },
        ],
        raw_start: 0,
        raw_end: 20,
      },
    );
    expect(steps.map((s) => s.value)).toEqual([
      'a@b.test',
      'YUBiLnRlc3Q=',
      'd%3AYUBiLnRlc3Q%3D',
      'q=d%3AYUBiLnRlc3Q%3D',
    ]);
    expect(steps.map((s) => s.label)).toEqual([
      'Typed into the form',
      'Base64-encoded',
      'URL-encoded',
      'Sent in the query q',
    ]);
  });

  it('names a hash and how its digest was written', () => {
    const steps = chainSteps(run, request, {
      ...finding,
      transform: 'sha1(typed(email)) base64url',
      decode_chain: [],
    });
    expect(steps.map((s) => s.label)).toContain('SHA-1 hash, written as base64url');
  });
});

describe('cellWord', () => {
  it('names the hash, then the prompt, then the part', () => {
    expect(cellWord([], 1)).toBe('clean');
    expect(cellWord([finding], 1)).toBe('query');
    expect(cellWord([{ ...finding, transform: 'md5(typed(email)) hex' }], 1)).toBe('md5');
    expect(cellWord([{ ...finding, location: 'prompt' }], 1)).toBe('prompt');
  });

  it('does not call a host clean when nothing was sent to it', () => {
    expect(cellWord([], 0)).toBe('not sent');
  });
});

describe('isBinaryText', () => {
  it('spots a body that was not UTF-8 text', () => {
    expect(isBinaryText('\u001f�\b')).toBe(true);
    expect(isBinaryText('{"a":1}\r\n')).toBe(false);
  });
});
