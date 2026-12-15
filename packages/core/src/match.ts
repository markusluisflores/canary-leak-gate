import { decodeLayers, type DecodeStep } from './decode';
import { buildNeedles } from './needles';
import { offsetMap, type OffsetMap } from './offsets';
import { requestUnits, type Unit } from './parts';
import { indexNeedles, search, type Hit, type NeedleIndex } from './search';
import type { Canary, Finding, Needle, Part, RequestRecord } from './types';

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

/** One needle found along one decoding chain, before chains to the same value are merged. */
type Candidate = Omit<Hit, 'start'> & {
  part: Part;
  partKey: string;
  chain: DecodeStep[];
  decodedStart: number;
  exactCase: boolean;
  rawStart: number;
  rawEnd: number;
  /** Where the match sits in the unit's text, mapped back through every layer of the chain. */
  span: Span;
};

type Span = { start: number; end: number };

const readsJson = (chain: DecodeStep[]) => chain.filter((s) => s.layer === 'json').length;

function preference(a: Candidate, b: Candidate): number {
  return (
    // A whole value outranks a piece of one.
    Number(PARTIAL_FORMS.has(a.needle.form)) - Number(PARTIAL_FORMS.has(b.needle.form)) ||
    // A longer needle outranks one inside it.
    b.needle.text.length - a.needle.text.length ||
    // Fewer layers other than JSON: the shallower reading of the value.
    a.chain.length - readsJson(a.chain) - (b.chain.length - readsJson(b.chain)) ||
    // A value found both in the text and in its JSON string is reported as inside the JSON.
    readsJson(b.chain) - readsJson(a.chain) ||
    // The match in the case the needle is written in.
    Number(b.exactCase) - Number(a.exactCase) ||
    // The shorter outermost token, which says more exactly where the value is.
    a.rawEnd - a.rawStart - (b.rawEnd - b.rawStart) ||
    // Needle order, so that the result never depends on the sort.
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
 * if they take up overlapping parts of the unit's text, whatever layers led to them; copies of a
 * value sit in different places, however deeply they are encoded.
 */
function merge(candidates: Candidate[]): Candidate[] {
  const taken = new Map<string, Span[]>();
  return candidates.sort(preference).filter(({ needle, span }) => {
    const spans = taken.get(needle.canaryType) ?? [];
    taken.set(needle.canaryType, spans);
    const i = after(spans, span.start);
    if ((spans[i]?.start ?? Infinity) < span.end) return false;
    spans.splice(i, 0, span);
    return true;
  });
}

function scanUnit(unit: Unit, index: NeedleIndex, seen: Map<string, Hit[]>): Candidate[] {
  const candidates: Candidate[] = [];
  // Offsets count from the start of the part, not of the unit cut from it.
  const shift = (at: number) => at + unit.offset;
  // One map per step, however many chains and matches go through it: chains share their steps.
  const maps = new Map<DecodeStep, OffsetMap>();
  const toUnit = (chain: DecodeStep[], at: number) =>
    chain.reduceRight((position, step, i) => {
      let map = maps.get(step);
      if (!map) maps.set(step, (map = offsetMap(chain[i - 1]?.to ?? unit.text, step)));
      return map(position);
    }, at);
  for (const { text, chain } of decodeLayers(unit.text, DEPTH, { query: unit.query })) {
    // The same decoded text turns up many times in a large body; it is searched once.
    let hits = seen.get(text);
    if (!hits) seen.set(text, (hits = search(index, text)));
    if (hits.length === 0) continue;

    const [first, ...rest] = chain;
    const token = first && { start: shift(first.from[0]), end: shift(first.from[1]) };
    const moved = first ? [{ ...first, from: [token!.start, token!.end] as [number, number] }] : [];
    for (const { needle, rank, start } of hits) {
      const end = start + needle.text.length;
      const span = { start: shift(toUnit(chain, start)), end: shift(toUnit(chain, end)) };
      const raw = token ?? span;
      candidates.push({
        part: unit.part,
        partKey: unit.partKey,
        needle,
        rank,
        chain: [...moved, ...rest],
        decodedStart: token ? start : span.start,
        exactCase: text.startsWith(needle.text, start),
        rawStart: raw.start,
        rawEnd: raw.end,
        span,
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
  // The path is read whole and by segment, and one value found both ways is one finding.
  const path = units.filter((unit) => unit.part === 'path');
  const groups = [path, ...units.slice(path.length).map((unit) => [unit])];
  return groups.flatMap((group) =>
    merge(group.flatMap((unit) => scanUnit(unit, index, seen)))
      .sort(
        (a, b) =>
          a.rawStart - b.rawStart ||
          a.span.start - b.span.start ||
          a.needle.canaryType.localeCompare(b.needle.canaryType),
      )
      .map((c): Finding => ({
        requestId: req.id,
        part: c.part,
        partKey: c.partKey,
        canaryType: c.needle.canaryType,
        transform: transform(c.needle),
        chain: c.chain,
        rawStart: c.rawStart,
        rawEnd: c.rawEnd,
        decodedStart: c.decodedStart,
        decodedEnd: c.decodedStart + c.needle.text.length,
        location: 'plain',
        truncated: c.part === 'body' && truncated,
      })),
  );
}
