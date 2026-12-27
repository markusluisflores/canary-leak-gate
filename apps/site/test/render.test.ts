import type { FindingsJson } from '@canary-leak-gate/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Inspector } from '../src/components/Inspector';
import { Matrix } from '../src/components/Matrix';
import type { Finding, SentRequest } from '../src/evidence';

const request: SentRequest = {
  id: 'r1',
  host: 'chat.helpbot.localhost',
  method: 'POST',
  url: 'http://chat.helpbot.localhost/v1',
  headers: {},
  body_text: 'a@b.test',
  initiator: 'fetch',
  truncated: false,
};

const finding: Finding = {
  request_id: 'r1',
  part: 'body',
  part_key: '',
  canary_type: 'email',
  transform: 'typed(email)',
  decode_chain: [],
  raw_start: 0,
  raw_end: 8,
  decoded_start: 0,
  decoded_end: 8,
  location: 'plain',
  truncated: false,
  rule: 'default',
};

const run = {
  canaries: [{ type: 'email', value: 'a@b.test', normalised_forms: [] }],
  strings: [],
  requests: [request],
  findings: [],
  policy_rules: [],
} as unknown as FindingsJson;

const inspect = (change: Partial<Finding> = {}, sent: Partial<SentRequest> = {}) =>
  renderToStaticMarkup(
    createElement(Inspector, {
      run: { ...run, requests: [{ ...request, ...sent }] },
      finding: { ...finding, ...change },
    }),
  );

describe('Inspector', () => {
  it.each([
    [{ message_index: 0, role: 'user' }, 'message 0, role user'],
    [{ message_index: 0 }, 'message 0'],
    [{ role: 'user' }, 'role user'],
    [{}, 'the match is in an AI prompt'],
  ])('shows only what a prompt finding has: %o', (place, text) => {
    expect(inspect({ location: 'prompt', ...place })).toContain(
      `<dt>AI prompt</dt><dd>${text}</dd>`,
    );
  });

  it('finds the content type under a header name in any case', () => {
    expect(inspect({}, { headers: { 'Content-Type': 'application/json' } })).toContain(
      '<dt>Content type</dt><dd>application/json</dd>',
    );
    expect(inspect()).toContain('<dt>Content type</dt><dd>none sent</dd>');
  });

  it('says when a body was not text', () => {
    const note = 'These are not the bytes as sent.';
    expect(inspect({}, { body_text: 'a@b.test\u0000' })).toContain(note);
    expect(inspect()).not.toContain(note);
  });
});

describe('Matrix', () => {
  it('shows a vendor with no captured request as not sent, without a tick', () => {
    const html = renderToStaticMarkup(
      createElement(Matrix, {
        run: { ...run, policy_rules: [{ host: 'silent.localhost', category: 'ads', allow: [] }] },
        selected: null,
        onSelect: () => {},
      }),
    );
    expect(html).toContain('not sent');
    expect(html).toContain('data-icon="none"');
    expect(html).not.toContain('data-icon="pass"');
    expect(html).not.toContain('clean');
  });
});
