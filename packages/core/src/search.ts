import { onBoundary } from './tokens';
import type { Needle } from './types';

// The shortest needle, so every needle can be indexed by its first six code units.
const PREFIX = 6;

type Entry = { needle: Needle; lower: string; rank: number };
export type NeedleIndex = Map<string, Entry[]>;
export type Hit = { needle: Needle; rank: number; start: number };

/** Lowercase of the same length, so that an offset into it is an offset into `s`. */
function lowercase(s: string): string {
  const lower = s.toLowerCase();
  if (lower.length === s.length) return lower;
  return s.replace(/[\s\S]/g, (c) => (c.toLowerCase().length === 1 ? c.toLowerCase() : c));
}

export function indexNeedles(needles: Needle[]): NeedleIndex {
  const index: NeedleIndex = new Map();
  needles.forEach((needle, rank) => {
    const lower = lowercase(needle.text);
    const key = lower.slice(0, PREFIX);
    const bucket = index.get(key) ?? [];
    bucket.push({ needle, lower, rank });
    index.set(key, bucket);
  });
  return index;
}

/**
 * Every place a needle sits in `text`, on its boundary. One pass over the text, so the cost does
 * not grow with the number of needles.
 */
export function search(index: NeedleIndex, text: string): Hit[] {
  const hits: Hit[] = [];
  if (text.length < PREFIX) return hits;
  const lower = lowercase(text);
  for (let start = 0; start <= text.length - PREFIX; start++) {
    for (const entry of index.get(lower.slice(start, start + PREFIX)) ?? []) {
      const { needle, rank } = entry;
      const there = needle.ignoreCase
        ? lower.startsWith(entry.lower, start)
        : text.startsWith(needle.text, start);
      if (there && onBoundary(text, start, start + needle.text.length, needle.boundary)) {
        hits.push({ needle, rank, start });
      }
    }
  }
  return hits;
}
