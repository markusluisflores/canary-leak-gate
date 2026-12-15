import { decodeLayers, type DecodeStep } from './decode';
import { buildNeedles } from './needles';
import { requestUnits, type Unit } from './parts';
import { indexNeedles, search, type Hit, type NeedleIndex } from './search';
import type { Canary, Finding, Needle, RequestRecord } from './types';

const DEPTH = 3;

// Forms that are one piece of a value: a match of the whole value in the same place outranks them.
const PARTIAL_FORMS = new Set([
  'local-part',
  'first',
  'last',
  'first-lowercase',
  'last-lowercase',
  'first-no-punct',
  'last-no-punct',
]);

/** One needle found along one decoding route, before routes to the same value are merged. */
type Candidate = Hit & {
  chain: DecodeStep[];
  decodedStart: number;
  exactCase: boolean;
  rawStart: number;
  rawEnd: number;
  /** The decoding steps up to any reading of JSON strings at the end. */
  route: string;
  /** Where the match sits in the text that `route` leads to, which tells two copies apart. */
  at: Span;
  /** The part of the unit the match takes up, which other routes may not report again. */
  claim: Span;
};

type Span = { start: number; end: number };

const readsJson = (chain: DecodeStep[]) => chain.filter((s) => s.layer === 'json').length;

function preference(a: Candidate, b: Candidate): number {
  return (
    Number(PARTIAL_FORMS.has(a.needle.form)) - Number(PARTIAL_FORMS.has(b.needle.form)) ||
    b.needle.text.length - a.needle.text.length ||
    a.chain.length - readsJson(a.chain) - (b.chain.length - readsJson(b.chain)) ||
    // A value found both in the text and in its JSON string is reported as inside the JSON.
    readsJson(b.chain) - readsJson(a.chain) ||
    Number(b.exactCase) - Number(a.exactCase) ||
    a.rawEnd - a.rawStart - (b.rawEnd - b.rawStart) ||
    a.rank - b.rank
  );
}

/** The index of the first of these sorted, disjoint spans that ends after `at`. */
function after(spans: Span[], at: number): number {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (spans[middle]!.end > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Keeps the preferred candidate of each value. Two candidates of one data type are the same value
 * if their claims overlap and they came by different routes; by the same route, only if they sit
 * in the same place in its text, so a value sent twice inside one token is reported twice.
 */
function merge(candidates: Candidate[]): Candidate[] {
  type Owner = Span & { route: string; taken: Span[] };
  const owners = new Map<string, Owner[]>();
  return candidates.sort(preference).filter(({ needle, route, at, claim }) => {
    const spans = owners.get(needle.canaryType) ?? [];
    owners.set(needle.canaryType, spans);
    const i = after(spans, claim.start);
    const owner = spans[i];
    if (!owner || owner.start >= claim.end) {
      spans.splice(i, 0, { ...claim, route, taken: [at] });
      return true;
    }
    if (owner.route !== route) return false;
    const j = after(owner.taken, at.start);
    if ((owner.taken[j]?.start ?? Infinity) < at.end) return false;
    owner.taken.splice(j, 0, at);
    return true;
  });
}

/** For each character of a JSON string literal's value, where it begins in the literal. */
function sourceOffsets(literal: string): (at: number) => number {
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
 * The route of a chain, and a mapping from its last string back to the text the route leads to.
 * Reading a JSON string is not a new route: the same value is visible in the document itself.
 */
function throughJson(unitText: string, chain: DecodeStep[]) {
  let steps = chain.length;
  while (chain[steps - 1]?.layer === 'json') steps--;
  const route = chain
    .slice(0, steps)
    .map((s) => `${s.layer}:${s.from[0]}-${s.from[1]}`)
    .join(' ');
  // Innermost first, each built once: many matches can share one long string.
  const strings = chain.slice(steps).map((step, i) => {
    const parent = steps + i === 0 ? unitText : chain[steps + i - 1]!.to;
    const [start, end] = step.from;
    return { start, offset: sourceOffsets(parent.slice(start, end)) };
  });
  strings.reverse();
  const map = (at: number) => strings.reduce((n, { start, offset }) => start + offset(n), at);
  return { route, map };
}

function scanUnit(unit: Unit, index: NeedleIndex, seen: Map<string, Hit[]>): Candidate[] {
  const candidates: Candidate[] = [];
  // Offsets count from the start of the part, not of the unit cut from it.
  const shift = (at: number) => at + unit.offset;
  for (const { text, chain } of decodeLayers(unit.text, DEPTH, { query: unit.query })) {
    // The same decoded text turns up many times in a large body; it is searched once.
    let hits = seen.get(text);
    if (!hits) seen.set(text, (hits = search(index, text)));
    if (hits.length === 0) continue;

    const [first, ...rest] = chain;
    const token = first && { start: shift(first.from[0]), end: shift(first.from[1]) };
    const moved = first ? [{ ...first, from: [token!.start, token!.end] as [number, number] }] : [];
    const { route, map } = throughJson(unit.text, chain);
    for (const { needle, rank, start } of hits) {
      const end = start + needle.text.length;
      let at = { start: map(start), end: map(end) };
      if (route === '') at = { start: shift(at.start), end: shift(at.end) };
      const claim = route === '' ? at : token!;
      const decodedStart = token ? start : shift(start);
      const raw = token ?? claim;
      candidates.push({
        needle,
        rank,
        start,
        chain: [...moved, ...rest],
        decodedStart,
        exactCase: text.startsWith(needle.text, start),
        rawStart: raw.start,
        rawEnd: raw.end,
        route,
        at,
        claim,
      });
    }
  }
  return candidates;
}

function transform({ canaryType, form, encoding, render }: Needle): string {
  const value = `${form}(${canaryType})`;
  if (encoding === 'plain') return value;
  return encoding === 'hex' ? `hex(${value})` : `${encoding}(${value}) ${render}`;
}

// A flow scans many requests for the same canaries, and hashing every form is not free.
let last: { key: string; index: NeedleIndex } | undefined;

function needleIndex(canaries: Canary[]): NeedleIndex {
  const key = JSON.stringify(canaries);
  if (last?.key !== key) last = { key, index: indexNeedles(buildNeedles(canaries)) };
  return last.index;
}

/**
 * Every place a canary leaves in this request, plain, encoded or hashed. Findings come in the
 * order path, query, headers, cookie, body, and by position within each.
 *
 * `rawStart` and `rawEnd` index into `partText(req, part, partKey)` and cover the outermost
 * encoded token; `decodedStart` and `decodedEnd` are exact in the innermost string, which is the
 * last step's `to`, or the part's text when the chain is empty. A body over the cap is read up to
 * it: see `isTruncated`, since a value past the cap leaves no finding to carry the flag.
 */
export function scan(req: RequestRecord, canaries: Canary[]): Finding[] {
  const index = needleIndex(canaries);
  const seen = new Map<string, Hit[]>();
  const { units, truncated } = requestUnits(req);
  return units.flatMap((unit) =>
    merge(scanUnit(unit, index, seen))
      .sort(
        (a, b) =>
          a.rawStart - b.rawStart ||
          a.at.start - b.at.start ||
          a.needle.canaryType.localeCompare(b.needle.canaryType),
      )
      .map((c): Finding => ({
        requestId: req.id,
        part: unit.part,
        partKey: unit.partKey,
        canaryType: c.needle.canaryType,
        transform: transform(c.needle),
        chain: c.chain,
        rawStart: c.rawStart,
        rawEnd: c.rawEnd,
        decodedStart: c.decodedStart,
        decodedEnd: c.decodedStart + c.needle.text.length,
        location: 'plain',
        truncated: unit.part === 'body' && truncated,
      })),
  );
}
