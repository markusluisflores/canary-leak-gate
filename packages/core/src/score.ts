import type { FindingsJson } from './findings';

/** What the scorer needs from a catalogue entry; a `CatalogueEntry` is one. */
export type ScoredEntry = {
  id: string;
  kind: 'leak' | 'control' | 'blind_spot' | 'unrealisable';
  category: string;
  /** Published beside the recall figures, and not gated. */
  outOfMatrix?: boolean;
};

export type Count = { hit: number; total: number };

export type Score = {
  /** Recall over the in-matrix leaks, by catalogue category. */
  byCategory: Record<string, Count>;
  outOfMatrix: Count;
  /** In-matrix leaks with no finding on their expected host. */
  missed: string[];
  /** Controls during whose page load there was a violation, on any host. */
  falsePositives: number;
  blindSpots: {
    notExercised: string[];
    missedAsDeclared: string[];
    caughtAlthoughDeclared: string[];
  };
  /** Entries with no result in the run. */
  notRun: string[];
  /** Every in-matrix leak found, no control reported and every entry run. */
  ok: boolean;
};

/** Scores a catalogue run. Blind spots are in neither the recall figures nor the controls. */
export function score(f: FindingsJson, catalogue: ScoredEntry[]): Score {
  const rows = new Map((f.catalogue_results ?? []).map((row) => [row.entry_id, row]));
  const entryOf = new Map(f.requests.map((r) => [r.id, r.entry_id]));
  const violating = new Set(f.findings.map((finding) => entryOf.get(finding.request_id)));

  const byCategory: Score['byCategory'] = {};
  const outOfMatrix: Count = { hit: 0, total: 0 };
  const blindSpots: Score['blindSpots'] = {
    notExercised: [],
    missedAsDeclared: [],
    caughtAlthoughDeclared: [],
  };
  const missed: string[] = [];
  const notRun: string[] = [];
  let falsePositives = 0;

  for (const entry of catalogue) {
    const row = rows.get(entry.id);
    if (!row) notRun.push(entry.id);
    if (entry.kind === 'leak') {
      const count = entry.outOfMatrix
        ? outOfMatrix
        : (byCategory[entry.category] ??= { hit: 0, total: 0 });
      count.total++;
      if (row?.actual === 'finding') count.hit++;
      else if (row && !entry.outOfMatrix) missed.push(entry.id);
    } else if (entry.kind === 'control') {
      if (row?.actual === 'finding' || violating.has(entry.id)) falsePositives++;
    } else if (entry.kind === 'blind_spot' && row?.outcome) {
      blindSpots[row.outcome].push(entry.id);
    }
  }

  const ok = catalogue.length > 0 && !missed.length && !notRun.length && falsePositives === 0;
  return { byCategory, outOfMatrix, missed, falsePositives, blindSpots, notRun, ok };
}
