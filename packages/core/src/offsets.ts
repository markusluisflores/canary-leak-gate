import { PERCENT_RUN, type DecodeStep } from './decode';

/**
 * Where a position in the text a step leads to sits in the text the step was cut from.
 *
 * For overlap tests only, never for offsets that are shown. The base64 and hex maps work from
 * byte offsets: they are monotone, but an end can fall short of the exclusive end of the last
 * character the match touches (base64 gives the start of the character holding the end byte).
 */
export type OffsetMap = (at: number) => number;

/** How many bytes the UTF-8 sequence that begins at `at` takes, or the invalid piece of one. */
function sequenceLength(bytes: number[], at: number): number {
  const lead = bytes[at]!;
  const length = lead < 0xc2 || lead > 0xf4 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  let low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  let high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  let taken = 1;
  for (; taken < length; taken++) {
    const next = bytes[at + taken];
    if (next === undefined || next < low || next > high) break;
    low = 0x80;
    high = 0xbf;
  }
  return taken;
}

const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });

/** URL and form text: a %XX run maps back byte by byte, and everything else one to one. */
function urlOffsets(source: string, length: number): OffsetMap {
  const offsets = new Uint32Array(length + 1);
  let out = 0;
  let copied = 0;
  const copy = (end: number) => {
    while (copied < end) offsets[out++] = copied++;
  };
  for (const run of source.matchAll(PERCENT_RUN)) {
    copy(run.index);
    const bytes = run[0]
      .slice(1)
      .split('%')
      .map((pair) => parseInt(pair, 16));
    let byte = 0;
    for (const character of utf8.decode(new Uint8Array(bytes))) {
      for (let unit = 0; unit < character.length; unit++) offsets[out++] = run.index + 3 * byte;
      byte += sequenceLength(bytes, byte);
    }
    copied = run.index + run[0].length;
  }
  copy(source.length);
  offsets[out] = source.length;
  return (at) => offsets[at]!;
}

/** The value of a JSON string literal, given without its quotes: an escape is one character. */
function jsonOffsets(literal: string): OffsetMap {
  if (!literal.includes('\\')) return (at) => at;
  const offsets = [0];
  for (let i = 0; i < literal.length; i = offsets.at(-1)!) {
    let width = 1;
    if (literal[i] === '\\') width = literal[i + 1] === 'u' ? 6 : 2;
    offsets.push(i + width);
  }
  return (at) => offsets[at]!;
}

/**
 * The UTF-8 byte offset of each position in decoded bytes. U+FFFD counts as one byte, as it
 * usually stands for one byte that was not UTF-8.
 */
function byteOffsets(text: string): Uint32Array {
  const offsets = new Uint32Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let width = code < 0x80 || code === 0xfffd ? 1 : code < 0x800 ? 2 : 3;
    // The two halves of a surrogate pair are four bytes together.
    if (code >= 0xd800 && code <= 0xdfff) width = 2;
    offsets[i + 1] = offsets[i]! + width;
  }
  return offsets;
}

/** The map for one step, where `parent` is the text the step was cut from. */
export function offsetMap(
  parent: string,
  { layer, from: [start, end], to }: DecodeStep,
): OffsetMap {
  if (layer === 'url' || layer === 'form' || layer === 'json') {
    const source = parent.slice(start, end);
    const map = layer === 'json' ? jsonOffsets(source) : urlOffsets(source, to.length);
    return (at) => start + map(at);
  }
  const bytes = byteOffsets(to);
  // Source characters for each byte: two in hex, four for every three in base64.
  const [characters, per] = layer === 'hex' ? [2, 1] : [4, 3];
  return (at) => Math.min(end, start + Math.floor((bytes[at]! * characters) / per));
}
