import type { Boundary } from './types';

/** A candidate encoded value and where it sits in the string it was cut from. */
export type Token = { start: number; end: number; text: string };

const MIN_BASE64 = 8;
// Six bytes, the shortest needle.
const MIN_HEX = 12;

const matches = (s: string, pattern: RegExp): Token[] =>
  Array.from(s.matchAll(pattern), (m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
  }));

/**
 * Runs of either base64 alphabet. The two are scanned separately because `/` belongs to one and
 * `-` and `_` to the other: `/v1/<token>` is one standard run but holds a clean URL-safe one.
 */
export function base64Tokens(s: string): (Token & { alphabet: 'base64' | 'base64url' })[] {
  const seen = new Set<string>();
  const patterns = [
    ['base64', /[A-Za-z0-9+/]+={0,2}/g],
    ['base64url', /[A-Za-z0-9_-]+={0,2}/g],
  ] as const;
  return patterns.flatMap(([alphabet, pattern]) =>
    matches(s, pattern).flatMap((token) => {
      const span = `${token.start}:${token.end}`;
      if (token.text.length < MIN_BASE64 || seen.has(span)) return [];
      seen.add(span);
      return [{ ...token, alphabet }];
    }),
  );
}

export function hexTokens(s: string): Token[] {
  return matches(s, /[0-9a-fA-F]+/g).filter(
    (t) => t.text.length >= MIN_HEX && t.text.length % 2 === 0,
  );
}

/**
 * The pieces of a string that can each be URL-encoded on their own. Only characters that URL
 * encoders always escape split it, so an encoded value is never cut in two.
 */
export function urlSegments(s: string): Token[] {
  return matches(s, /[^\s&"<>]+/g);
}

/**
 * The value of each `key=value` pair in a segment, pairs being separated by `;`. Decoded without
 * its key, an encoded JSON document can be parsed.
 */
export function pairValues({ start, text }: Token): Token[] {
  let next = start;
  return text.split(';').flatMap((pair) => {
    const at = next;
    next += pair.length + 1;
    const equals = pair.indexOf('=');
    if (equals < 0) return [];
    return [{ start: at + equals + 1, end: at + pair.length, text: pair.slice(equals + 1) }];
  });
}

export function onBoundary(s: string, start: number, end: number, boundary: Boundary): boolean {
  if (boundary === 'none') return true;
  const word = boundary === 'alnum' ? '[\\p{L}\\p{N}]' : '\\p{N}';
  // Two code units, so that a surrogate pair is read as one character. The character before is
  // picked out here because a `$`-anchored pattern misses a surrogate pair in V8.
  const before = Array.from(s.slice(Math.max(0, start - 2), start)).at(-1) ?? '';
  return (
    !new RegExp(word, 'u').test(before) && !new RegExp(`^${word}`, 'u').test(s.slice(end, end + 2))
  );
}
