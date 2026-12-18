import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import LZString from 'lz-string';
import type { Canary } from '@canary-leak-gate/core';
import type { CatalogueEntry } from './catalogue';
import { vendorByName } from './vendors';

/** What the browser is asked to send for one catalogue entry. */
export type OutboundRequest = {
  /** The host the browser sends to (for a server-forward leak, the first party). */
  host: string;
  method: string;
  /** Path and query, already percent-encoded. */
  path: string;
  /** Names as the entry gave them. `content-type` is nominal: a Blob or FormData sets its own. */
  headers: Record<string, string>;
  body?: Uint8Array | string;
  transport: CatalogueEntry['transport'];
  bodyType: CatalogueEntry['bodyType'];
  /** Plan addition: with `formdata`, `body` is the value of this field. */
  formField?: string;
  /** Plan addition: the blind-spot channel, which the page realises instead of `transport`. */
  via?: CatalogueEntry['via'];
};

/** An entry the interpreter cannot turn into a request. It says why; the entry is never changed. */
export class InterpretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InterpretError';
  }
}

type Value = string | Uint8Array;
type Step = CatalogueEntry['transform'][number];

const utf8 = (s: string) => new TextEncoder().encode(s);

function str(v: Value, op: string): string {
  if (typeof v !== 'string') throw new InterpretError(`${op} needs text but the value is bytes`);
  return v;
}

/** Percent-encoding that `URLSearchParams` writes back unchanged (spaces as +). */
function formEncode(s: string): string {
  return encodeURIComponent(s)
    .replace(/[!'()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replaceAll('%20', '+');
}

/** Padded base64 of bytes, optionally in the URL-safe alphabet and unpadded. */
function b64(bytes: Uint8Array, urlSafe: boolean, padding: boolean): string {
  let out = Buffer.from(bytes).toString('base64');
  if (urlSafe) out = out.replaceAll('+', '-').replaceAll('/', '_');
  if (padding) return out;
  let end = out.length;
  while (end > 0 && out[end - 1] === '=') end--;
  return out.slice(0, end);
}

function digest(algo: string, s: string, args: Record<string, unknown>): string {
  const bytes = createHash(algo).update(utf8(s)).digest();
  const render = args['render'];
  const padding = args['padding'] !== false;
  if (render === 'hex') return Buffer.from(bytes).toString('hex');
  if (render === 'hex_upper') return Buffer.from(bytes).toString('hex').toUpperCase();
  if (render === 'base64') return b64(bytes, false, padding);
  if (render === 'base64url') return b64(bytes, true, padding);
  throw new InterpretError(`${algo}: unknown render ${String(render)}`);
}

/** The same character class, shifted: digits by 5, letters by 13. Never equal to the input. */
function shift(s: string): string {
  return s.replace(/[0-9A-Za-z]/g, (c) => {
    if (c >= '0' && c <= '9') return String((Number(c) + 5) % 10);
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

function decoy(s: string, dataType: CatalogueEntry['dataType']): string {
  if (dataType !== 'email') return shift(s);
  const at = s.lastIndexOf('@');
  return at < 0 ? shift(s) : `${shift(s.slice(0, at))}${s.slice(at)}`;
}

/** Deterministic text from the entry id, so a random-looking control is the same every run. */
function random(entryId: string, alphabet: string, length: number): string {
  const chars =
    alphabet === 'hex'
      ? '0123456789abcdef'
      : alphabet === 'digits'
        ? '0123456789'
        : alphabet === 'letters'
          ? 'abcdefghijklmnopqrstuvwxyz'
          : '';
  if (!chars) throw new InterpretError(`random: unknown alphabet ${alphabet}`);
  let out = '';
  for (let block = 0; out.length < length; block++) {
    for (const byte of createHash('sha256').update(`${entryId}:${block}`).digest())
      if (out.length < length) out += chars[byte % chars.length];
  }
  return out;
}

/** Place `leaf` at a dot path; `extra` goes beside it. Null-prototype objects keep `__proto__` a plain key. */
function placeJson(leaf: string, path: string, extra: Record<string, unknown> | undefined): string {
  const keys = path.split('.');
  const last = keys.pop() as string;
  let node: Record<string, unknown> = Object.create(null);
  node[last] = leaf;
  for (const [k, v] of Object.entries(extra ?? {})) node[k] = v;
  for (const key of keys.reverse()) {
    const parent: Record<string, unknown> = Object.create(null);
    parent[key] = node;
    node = parent;
  }
  return JSON.stringify(node);
}

function applyStep(step: Step, v: Value, entry: CatalogueEntry): Value {
  const args = (step.args ?? {}) as Record<string, unknown>;
  const op = step.op;
  switch (op) {
    case 'trim':
      return str(v, op).trim();
    case 'lowercase':
      return str(v, op).toLowerCase();
    case 'uppercase':
      return str(v, op).toUpperCase();
    case 'remove_spaces':
      return str(v, op).replaceAll(' ', '');
    case 'remove_punctuation':
      return str(v, op).replace(/[^\p{L}\p{N} ]/gu, '');
    case 'digits_only':
      return str(v, op).replace(/\D/g, '');
    case 'local_part': {
      const s = str(v, op);
      const at = s.lastIndexOf('@');
      return at < 0 ? s : s.slice(0, at);
    }
    case 'name_part': {
      const tokens = str(v, op).trim().split(/\s+/);
      const part = args['part'];
      if (part === 'first') return tokens[0] as string;
      if (part === 'last') return tokens[tokens.length - 1] as string;
      if (part === 'full') return tokens.join(' ');
      if (part === 'joined') return tokens.join('');
      throw new InterpretError(`name_part: unknown part ${String(part)}`);
    }
    case 'prefix':
      return String(args['text']) + str(v, op);
    case 'suffix':
      return str(v, op) + String(args['text']);
    case 'group': {
      const s = str(v, op);
      const sizes = args['sizes'] as number[];
      if (sizes.reduce((a, b) => a + b, 0) !== s.length)
        throw new InterpretError(
          `group: sizes ${sizes.join('+')} do not fit ${s.length} characters`,
        );
      const groups: string[] = [];
      let at = 0;
      for (const n of sizes) groups.push(s.slice(at, (at += n)));
      return groups.join(String(args['separator']));
    }
    case 'decoy':
      return decoy(str(v, op), entry.dataType);
    case 'replace_digit': {
      const s = str(v, op);
      const index = args['index'] as number;
      let seen = -1;
      let done = false;
      const out = s.replace(/\d/g, (d) => {
        seen++;
        if (seen !== index) return d;
        done = true;
        return String((Number(d) + 1) % 10);
      });
      if (!done) throw new InterpretError(`replace_digit: no digit at index ${index}`);
      return out;
    }
    case 'slice':
      return str(v, op).slice(args['start'] as number, args['end'] as number);
    case 'random':
      return random(entry.id, String(args['alphabet']), args['length'] as number);
    case 'redact':
      return '[redacted]';
    case 'url_encode': {
      const enc = encodeURIComponent(str(v, op));
      return args['plus_for_space'] === true ? enc.replaceAll('%20', '+') : enc;
    }
    case 'base64':
      return b64(
        typeof v === 'string' ? utf8(v) : v,
        args['url_safe'] === true,
        args['padding'] !== false,
      );
    case 'hex': {
      const hex = Buffer.from(typeof v === 'string' ? utf8(v) : v).toString('hex');
      return args['uppercase'] === true ? hex.toUpperCase() : hex;
    }
    case 'md5':
    case 'sha1':
    case 'sha256':
    case 'sha512':
      return digest(op, str(v, op), args);
    case 'json':
      return placeJson(
        str(v, op),
        String(args['path']),
        args['extra'] as Record<string, unknown> | undefined,
      );
    case 'json_escape': {
      const s = str(v, op);
      if (args['style'] === 'solidus') return s.replaceAll('/', '\\/');
      if (args['style'] === 'unicode') return s.replaceAll('@', '\\u0040');
      throw new InterpretError(`json_escape: unknown style ${String(args['style'])}`);
    }
    case 'form_field':
      return `${formEncode(String(args['key']))}=${formEncode(str(v, op))}`;
    case 'chat':
      return JSON.stringify({
        model: 'helpbot-1',
        messages: [{ role: args['role'], content: str(v, op) }],
      });
    case 'gzip':
      return new Uint8Array(gzipSync(typeof v === 'string' ? utf8(v) : v));
    case 'lzstring':
      return LZString.compressToBase64(str(v, op));
    case 'mime_linebreaks':
      return (str(v, op).match(/.{1,76}/g) ?? []).join('\r\n');
    default:
      throw new InterpretError(`unknown transform op ${op}`);
  }
}

/** Percent-encode a path one segment at a time, so `/` inside the value stays a separator. */
const encodePath = (s: string) => s.split('/').map(encodeURIComponent).join('/');

const FORM = 'application/x-www-form-urlencoded';

/** Headers a page script cannot set (the Fetch spec's forbidden names); Referer is handled apart. */
const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'permissions-policy',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
]);

function forbiddenHeader(name: string): boolean {
  const n = name.toLowerCase();
  return FORBIDDEN_HEADERS.has(n) || n.startsWith('sec-') || n.startsWith('proxy-');
}

/** The content type a vendor script would send for this value. */
function contentType(lastOp: string | undefined, body: Value): string {
  if (typeof body !== 'string') return 'application/octet-stream';
  if (lastOp === 'json' || lastOp === 'json_escape' || lastOp === 'chat') return 'application/json';
  if (lastOp === 'form_field') return FORM;
  return 'text/plain;charset=UTF-8';
}

/**
 * Turn a catalogue entry into the request its vendor script would send, from the typed canaries.
 * The transform chain is applied as data; nothing here is specific to an entry.
 *
 * Placement: a query or path value gets standard percent-encoding on top of whatever the chain
 * did; a header value goes as given; a body goes as the chain left it.
 */
export function interpret(entry: CatalogueEntry, canaries: Canary[]): OutboundRequest {
  const canary = canaries.find((c) => c.type === entry.dataType);
  if (!canary) throw new InterpretError(`no ${entry.dataType} canary for ${entry.id}`);
  if (entry.part === 'cookie')
    throw new InterpretError(
      'cookie: a page script cannot set a cookie for another host, so this cannot be sent',
    );

  let value: Value = canary.value;
  for (const step of entry.transform) value = applyStep(step, value, entry);
  const lastOp = entry.transform.at(-1)?.op;

  const vendor = vendorByName(entry.vendor);
  if (!vendor) throw new InterpretError(`unknown vendor ${entry.vendor}`);
  const relay = entry.via === 'serverForward' ? vendorByName('firstparty') : undefined;
  const sendTo = relay ?? vendor;

  let path = relay ? `${relay.basePath}/relay/${entry.expectedHost}` : vendor.basePath;
  const headers: Record<string, string> = {};
  let body: Value | undefined;

  switch (entry.part) {
    case 'query':
      path += `?${encodeURIComponent(entry.partKey)}=${encodeURIComponent(str(value, 'query'))}`;
      break;
    case 'path':
      path += `/${encodePath(str(value, 'path'))}`;
      break;
    case 'header':
      if (forbiddenHeader(entry.partKey))
        throw new InterpretError(
          `header ${entry.partKey}: a page script cannot set this header, so it cannot be sent`,
        );
      headers[entry.partKey] = str(value, 'header');
      break;
    case 'body':
      body = value;
      break;
  }

  const hasBody = entry.part === 'body' && entry.bodyType !== 'none';
  if (
    hasBody &&
    value !== undefined &&
    entry.bodyType !== 'formdata' &&
    entry.bodyType !== 'urlsearchparams'
  )
    headers['content-type'] = contentType(lastOp, value);

  const out: OutboundRequest = {
    host: sendTo.host,
    method: hasBody || entry.transport === 'sendBeacon' ? 'POST' : 'GET',
    path,
    headers,
    transport: entry.transport,
    bodyType: entry.bodyType,
  };
  if (hasBody && body !== undefined) out.body = body;
  if (hasBody && entry.bodyType === 'formdata') out.formField = entry.partKey;
  if (entry.via) out.via = entry.via;
  return out;
}
