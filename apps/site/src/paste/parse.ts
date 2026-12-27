import { MAX_BODY_BYTES, type RequestRecord } from '@canary-leak-gate/core';

export type Parsed = { ok: true; req: RequestRecord } | { ok: false; error: string };

const EXPECTED =
  'Expected a raw HTTP request (request line, headers, a blank line, the body) or a URL that starts with http:// or https://.';
const REQUEST_LINE = /^[A-Z]+ (\S+)(?: HTTP\/\d(?:\.\d)?)?$/;
const HEADER = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+):[ \t]*(.*?)[ \t]*$/;
const ABSOLUTE = /^https?:\/\//i;
// The detector's scan time grows with the square of the header count. No real request has this many.
const MAX_HEADER_LINES = 500;

const refuse = (error: string): Parsed => ({ ok: false, error });

/** The host a browser would connect to, or undefined. Userinfo and the port are dropped. */
function hostOf(url: string): string | undefined {
  // Before the query a browser reads `\` as `/`, which the detector does not.
  if (url.split(/[?#]/)[0]!.includes('\\')) return undefined;
  try {
    return new URL(url).hostname || undefined;
  } catch {
    return undefined;
  }
}

/** Header names as first written; a repeated one is joined as HTTP joins it. */
function readHeaders(lines: string[]): Record<string, string> | string {
  if (lines.length > MAX_HEADER_LINES) {
    return `More than ${MAX_HEADER_LINES} header lines, which would take too long to scan here. Paste fewer.`;
  }
  const headers = new Map<string, [name: string, value: string]>();
  for (const [index, line] of lines.entries()) {
    const [, name, value = ''] = HEADER.exec(line) ?? [];
    if (!name) {
      return `Line ${index + 2} is not a header (Name: value). Put a blank line before the body.`;
    }
    const key = name.toLowerCase();
    const before = headers.get(key);
    const joint = key === 'cookie' ? '; ' : ', ';
    headers.set(key, before ? [before[0], `${before[1]}${joint}${value}`] : [name, value]);
  }
  return Object.fromEntries(headers.values());
}

/** A pasted raw HTTP request, or a bare URL (read as a GET), as the detector reads requests. */
export function parseRequestText(text: string): Parsed {
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return refuse('Longer than 1 MiB. The gate fails a body that large, so paste less.');
  }
  const message = text.replaceAll('\r\n', '\n').trimStart();
  if (!message) return refuse(`Nothing to scan. ${EXPECTED}`);

  const blank = message.indexOf('\n\n');
  const head = (blank < 0 ? message.trimEnd() : message.slice(0, blank)).split('\n');
  const body = blank < 0 ? '' : message.slice(blank + 2);
  const first = head[0]!.trimEnd();

  const request = (
    method: string,
    url: string,
    host: string,
    headers: Record<string, string>,
  ): Parsed => ({
    ok: true,
    req: {
      id: 'pasted',
      host,
      method,
      url,
      headers,
      ...(body && { bodyText: body }),
      initiator: 'other',
    },
  });

  if (ABSOLUTE.test(first)) {
    const url = message.trimEnd();
    const host = /\s/.test(url) ? undefined : hostOf(url);
    return host
      ? request('GET', url, host, {})
      : refuse(
          `This is not one URL: it has a space, a backslash before the query or no host. ${EXPECTED}`,
        );
  }

  const target = REQUEST_LINE.exec(first)?.[1];
  if (!target) return refuse(`The first line is neither a request line nor a URL. ${EXPECTED}`);
  const headers = readHeaders(head.slice(1));
  if (typeof headers === 'string') return refuse(headers);

  const named = Object.entries(headers).find(([name]) => name.toLowerCase() === 'host')?.[1];
  // A full URL in the request line names the host, whatever the Host header says.
  let url = target;
  if (!ABSOLUTE.test(target)) {
    if (!named || !target.startsWith('/') || /[\s/\\?#@]/.test(named)) {
      return refuse('No host: add a Host header, or give a full URL in the request line.');
    }
    url = `http://${named}${target}`;
  }
  const host = hostOf(url);
  return host
    ? request(first.slice(0, first.indexOf(' ')), url, host, headers)
    : refuse(
        'No host: the URL or the Host header does not name one, or the URL has a backslash before the query.',
      );
}
