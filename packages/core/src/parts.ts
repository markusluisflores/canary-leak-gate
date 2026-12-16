import type { Part, RequestRecord } from './types';

/** Seed 4.4: a body is scanned up to this many bytes, and flagged when it is longer. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** One string to decode on its own, and where it sits in the text of its part. */
export type Unit = {
  part: Part;
  partKey: string;
  offset: number;
  text: string;
  /** Query or form text, where `+` is a space. */
  query: boolean;
};

const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * The body as scanned. Bytes are read as UTF-8 with U+FFFD for what is not, which leaves every
 * ASCII and UTF-8 needle inside a binary body in place.
 */
function bodyView({ bodyBytes, bodyText = '' }: RequestRecord) {
  if (bodyBytes) {
    const truncated = bodyBytes.length > MAX_BODY_BYTES;
    return { text: utf8.decode(bodyBytes.subarray(0, MAX_BODY_BYTES)), truncated };
  }
  // A code unit is at most three bytes, so a short string needs no counting.
  if (bodyText.length * 3 <= MAX_BODY_BYTES) return { text: bodyText, truncated: false };
  const { read } = new TextEncoder().encodeInto(bodyText, new Uint8Array(MAX_BODY_BYTES));
  return { text: bodyText.slice(0, read), truncated: read < bodyText.length };
}

/** Whether the body is longer than what `scan` reads of it. */
export const isTruncated = (req: RequestRecord): boolean => bodyView(req).truncated;

/** Every value sent under a lowercase name, joined as HTTP joins repeated fields. */
function header({ headers }: RequestRecord, name: string): string | undefined {
  const values = Object.entries(headers).flatMap(([key, value]) =>
    key.toLowerCase() === name ? [value] : [],
  );
  if (values.length === 0) return undefined;
  return values.join(name === 'cookie' ? '; ' : ', ');
}

/** The path and query as sent: nothing is re-encoded, and a fragment is never sent. */
function splitUrl(url: string) {
  const [, path = '', query = ''] =
    /^(?:[a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)(?:\?([^#]*))?/i.exec(url) ?? [];
  return { path, query };
}

/** The text that the raw spans of a finding in this part index into. */
export function partText(req: RequestRecord, part: Part, partKey: string): string {
  if (part === 'body') return bodyView(req).text;
  if (part === 'header') return header(req, partKey) ?? '';
  if (part === 'cookie') return header(req, 'cookie') ?? '';
  return splitUrl(req.url)[part];
}

/** A parameter name as a reader would write it. */
function decodeName(name: string): string {
  try {
    return decodeURIComponent(name.replaceAll('+', ' '));
  } catch {
    return name;
  }
}

/** The names and values of a list of `name=value` pairs, each to be decoded on its own. */
function pairs(text: string, separator: '&' | ';', part: Part): Unit[] {
  const query = separator === '&';
  let next = 0;
  return text.split(separator).flatMap((pair) => {
    const offset = next;
    next += pair.length + 1;
    const equals = pair.indexOf('=');
    const name = equals < 0 ? pair : pair.slice(0, equals);
    const partKey = query ? decodeName(name) : name.trim();
    const units = [{ part, partKey, offset, text: name, query }];
    if (equals >= 0) {
      const value = pair.slice(equals + 1);
      units.push({ part, partKey, offset: offset + equals + 1, text: value, query });
    }
    return units.filter((unit) => unit.text);
  });
}

/**
 * The preamble, each part's headers and content, and the epilogue. Splitting first lets a JSON
 * part be parsed; a body that never names its boundary is read whole.
 */
function multipart(body: string, boundary: string): Unit[] {
  const delimiter = `--${boundary}`;
  let next = 0;
  return body.split(delimiter).flatMap((chunk) => {
    const offset = next;
    next += chunk.length + delimiter.length;
    const unit = (partKey: string, at: number, text: string): Unit => ({
      part: 'body',
      partKey,
      offset: offset + at,
      text,
      query: false,
    });
    const blank = /\r?\n\r?\n/.exec(chunk);
    if (!blank) return [unit('', 0, chunk)];
    const head = chunk.slice(0, blank.index);
    const content = blank.index + blank[0].length;
    const name = /\bname="([^"]*)"/i.exec(head)?.[1] ?? '';
    return [unit(name, 0, head), unit(name, content, chunk.slice(content).replace(/\r?\n$/, ''))];
  });
}

function bodyUnits(req: RequestRecord, body: string): Unit[] {
  const type = header(req, 'content-type') ?? '';
  const boundary = /^\s*multipart\/.*?\bboundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (boundary) return multipart(body, boundary[1] ?? boundary[2]!);
  // A JSON document sent under the form type is still read as JSON.
  if (/x-www-form-urlencoded/i.test(type) && !/^\s*[[{]/.test(body)) {
    return pairs(body, '&', 'body');
  }
  return [{ part: 'body', partKey: '', offset: 0, text: body, query: false }];
}

/**
 * The whole path, then each of its segments on its own. A base64 run goes through `/`, so in the
 * whole path one that holds a `+` or a `/` begins at an earlier slash; and splitting alone would
 * cut a digest sent with its `/` unencoded.
 */
function pathUnits(path: string): Unit[] {
  const unit = (offset: number, text: string): Unit => ({
    part: 'path',
    partKey: '',
    offset,
    text,
    query: false,
  });
  return [unit(0, path), ...Array.from(path.matchAll(/[^/]+/g), (m) => unit(m.index, m[0]))];
}

/** Everything in a request that leaves the browser, cut into strings in a fixed order. */
export function requestUnits(req: RequestRecord): { units: Unit[]; truncated: boolean } {
  const { path, query } = splitUrl(req.url);
  const names = new Set(Object.keys(req.headers).map((name) => name.toLowerCase()));
  names.delete('cookie');
  const headers = [...names].sort();
  const { text: body, truncated } = bodyView(req);
  const units: Unit[] = [
    ...pathUnits(path),
    ...pairs(query, '&', 'query'),
    ...headers.map((name): Unit => ({
      part: 'header',
      partKey: name,
      offset: 0,
      text: header(req, name) ?? '',
      query: false,
    })),
    ...pairs(header(req, 'cookie') ?? '', ';', 'cookie'),
  ];
  // Not spread into push: a form body can hold more pairs than a call takes arguments.
  return { units: units.concat(bodyUnits(req, body)), truncated };
}
