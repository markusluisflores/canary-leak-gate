import { base64Tokens, hexTokens, pairValues, urlSegments } from './tokens';

export type DecodeStep = {
  layer: 'url' | 'base64' | 'base64url' | 'hex' | 'json' | 'form';
  /**
   * The span of the encoded token in the previous step's text (the input to `decodeLayers`, for
   * the first step), in UTF-16 code units, not bytes. `scan` rewrites the first step of each
   * finding's chain: see `Finding.chain`.
   */
  from: [number, number];
  to: string;
};

export type Decoded = { text: string; chain: DecodeStep[] };

// ignoreBOM keeps a leading U+FEFF, so offsets into the decoded text stay true.
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

// Invalid sequences become U+FFFD, so text inside a binary payload stays searchable.
const fromBytes = (bytes: number[]) => utf8.decode(new Uint8Array(bytes));

/** Whether decoded bytes look enough like text to be worth decoding again. */
function mostlyPrintable(text: string): boolean {
  const unprintable = text.match(/(?![\t\n\r])[\p{Cc}\uFFFD]/gu)?.length ?? 0;
  return unprintable <= text.length * 0.2;
}

function decodeBase64(token: string): string | undefined {
  const body = token.replace(/=+$/, '').replaceAll('-', '+').replaceAll('_', '/');
  if (body.length % 4 === 1) return undefined;
  return fromBytes(Array.from(atob(body), (c) => c.charCodeAt(0)));
}

function decodeHex(token: string): string {
  return fromBytes(Array.from(token.match(/../g) ?? [], (pair) => parseInt(pair, 16)));
}

/**
 * Turns `+` into a space where it means one: everywhere if `query` says the whole segment is query
 * or form text, otherwise only after its first `?`, as in a URL carried in a header or inside
 * another value.
 */
function spacePluses(segment: string, query: boolean): string {
  const start = query ? 0 : segment.indexOf('?');
  if (start < 0) return segment;
  return segment.slice(0, start) + segment.slice(start).replaceAll('+', ' ');
}

export const PERCENT_RUN = /(?:%[0-9a-fA-F]{2})+/g;

/** Decodes every %XX run; a `%` that does not start one is left as it is. */
function decodeUrl(segment: string): string {
  return segment.replace(PERCENT_RUN, (run) => decodeHex(run.replaceAll('%', '')));
}

/**
 * The string literals of a JSON document, keys included, or undefined when `s` is not JSON. A
 * parsed value has no position, so each literal is read out of the source and parsed on its own.
 */
function jsonStrings(s: string): DecodeStep[] | undefined {
  if (!/^\s*["[{]/.test(s)) return undefined;
  try {
    JSON.parse(s);
  } catch {
    return undefined;
  }
  return Array.from(s.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"/g), (m) => ({
    layer: 'json',
    from: [m.index + 1, m.index + m[0].length - 1],
    to: JSON.parse(m[0]) as string,
  }));
}

/** Every way of removing one layer from `s`. */
function decodeOnce(s: string, query: boolean): DecodeStep[] {
  // JSON is read through its strings only, so that the chain says the value was inside it.
  const strings = jsonStrings(s);
  if (strings) return strings;

  const steps: DecodeStep[] = [];
  const add = (layer: DecodeStep['layer'], start: number, end: number, to: string | undefined) => {
    if (to !== undefined) steps.push({ layer, from: [start, end], to });
  };
  let previousEnd = 0;
  let openQuery = false;
  for (const segment of urlSegments(s)) {
    // A later parameter of a carried query string: only `&` lies between it and the `?`.
    const carried: boolean = openQuery && /^&+$/.test(s.slice(previousEnd, segment.start));
    openQuery = carried || segment.text.includes('?');
    previousEnd = segment.end;
    for (const { start, end, text } of [segment, ...pairValues(segment)]) {
      const spaced = spacePluses(text, query || carried);
      const to = decodeUrl(spaced);
      if (to !== text) add(spaced !== text ? 'form' : 'url', start, end, to);
    }
  }
  for (const { start, end, text, alphabet } of base64Tokens(s)) {
    add(alphabet, start, end, decodeBase64(text));
  }
  for (const { start, end, text } of hexTokens(s)) {
    add('hex', start, end, decodeHex(text));
  }
  return steps;
}

/**
 * The input and everything reachable from it through at most `depth` reversible layers, shortest
 * chain first. `query` marks the input as a query string or form body, where `+` means a space;
 * it does not carry over to decoded text. Without it, and in decoded text, `+` is still a space
 * after a `?`: in the rest of that segment or pair value, and in the segments joined to it by `&`.
 */
export function decodeLayers(
  s: string,
  depth: number,
  { query = false }: { query?: boolean } = {},
): Decoded[] {
  const found: Decoded[] = [{ text: s, chain: [] }];
  const seen = new Set<string>();
  // `found` grows while it is read, which makes this breadth-first.
  for (const { text, chain } of found) {
    if (chain.length >= depth) continue;
    const last = chain.at(-1);
    const binaryLayer = last?.layer.startsWith('base64') || last?.layer === 'hex';
    if (binaryLayer && !mostlyPrintable(text)) continue;
    for (const step of decodeOnce(text, query && chain.length === 0)) {
      const next = [...chain, step];
      // The same text from the same place is one result; a second occurrence is another.
      const key = JSON.stringify([next.map((n) => n.from), step.to]);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ text: step.to, chain: next });
    }
  }
  return found;
}
