import type {
  CatalogueResult,
  RequestRecord,
  Score,
  Violation,
  Count,
} from '@canary-leak-gate/core';
import type { CatalogueEntry, Received } from '@canary-leak-gate/demo';
import { catalogueResult } from './report/json';

/** One page load's requests and violations, and the entry it played, if any. */
export type Load = {
  entryId?: string;
  requests: RequestRecord[];
  violations: Violation[];
};

/**
 * Several page loads as one run. Capture numbers requests from `r1` in every context, so ids are
 * renumbered in requests and violations alike.
 */
export function joinRuns(loads: Load[]): {
  requests: (RequestRecord & { entryId?: string })[];
  violations: Violation[];
} {
  const requests: (RequestRecord & { entryId?: string })[] = [];
  const violations: Violation[] = [];
  for (const load of loads) {
    const renamed = new Map<string, string>();
    for (const req of load.requests) {
      const id = `r${requests.length + 1}`;
      renamed.set(req.id, id);
      requests.push({ ...req, id, ...(load.entryId ? { entryId: load.entryId } : {}) });
    }
    for (const violation of load.violations) {
      const id = renamed.get(violation.requestId);
      if (!id) throw new Error(`violation of unlisted request ${violation.requestId}`);
      violations.push({ ...violation, requestId: id });
    }
  }
  return { requests, violations };
}

const HASH = /^(md5|sha1|sha256|sha512)$/;

/** A first-name or last-name form in a transform label (see `FORM_NAMES` in core). */
const NAME_PIECE = /\b(first|last)(?:-lowercase|-no-punct)?\(/;

/**
 * Whether a violation is the one a leak entry expects (AC2: type, host and transform; the host is
 * the caller's). It must be of the entry's data type, name the entry's hash, or no hash if the
 * entry hashes nothing, and be the whole value unless the entry itself sends only that part of it:
 * the local part of an email, or a first or last name.
 */
function isExpected(entry: CatalogueEntry, { canaryType, transform }: Violation): boolean {
  const ops = entry.transform.map((step) => step.op);
  const hash = ops.find((op) => HASH.test(op));
  const named = /^(md5|sha1|sha256|sha512)\(/.exec(transform)?.[1];
  const sent = entry.transform.find((step) => step.op === 'name_part')?.args?.['part'];
  const piece = NAME_PIECE.exec(transform)?.[1];
  return (
    canaryType === entry.dataType &&
    (piece === undefined || piece === sent) &&
    named === hash &&
    (ops.includes('local_part') || !transform.includes('local-part('))
  );
}

/**
 * What an entry's own page load showed. A leak or control that never reached its host proves
 * nothing (a control would read as passed), so that is a fault in the harness; only a blind spot
 * may go unsent.
 */
export function observe(
  entry: CatalogueEntry,
  load: { requests: RequestRecord[]; violations: Violation[]; received: Received[] },
): CatalogueResult {
  const onHost = new Set(
    load.requests.filter((r) => r.host === entry.expectedHost).map((r) => r.id),
  );
  const reached = load.received.some((r) => r.host === entry.expectedHost);
  if (!reached && (entry.kind === 'leak' || entry.kind === 'control'))
    throw new Error(`${entry.id}: harness error, the send never reached ${entry.expectedHost}`);
  return catalogueResult({
    entryId: entry.id,
    kind: entry.kind,
    expected: entry.expected,
    // A control or blind spot is judged on any violation there; a leak only on the expected one.
    actual: load.violations.some(
      (v) => onHost.has(v.requestId) && (entry.kind !== 'leak' || isExpected(entry, v)),
    )
      ? 'finding'
      : 'none',
    reached,
  });
}

/** The findings JSON fields that say which run this is. */
export function runMeta(env: Record<string, string | undefined>) {
  const id = env['GITHUB_RUN_ID'];
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo } = env;
  return {
    runId: id ?? 'local',
    // On a pull request GITHUB_SHA is a throwaway merge commit; the workflow passes the head.
    gitSha: env['HEAD_SHA'] ?? env['GITHUB_SHA'] ?? 'local',
    ciRunUrl: id && server && repo ? `${server}/${repo}/actions/runs/${id}` : '',
    startedAt: new Date().toISOString(),
  };
}

/** Recall by category and the other counts, as markdown for the job summary and the log. */
export function scoreSummary(s: Score): string {
  const cell = ({ hit, total }: Count) => `${hit} / ${total}`;
  const categories = Object.entries(s.byCategory).sort(([a], [b]) => a.localeCompare(b));
  const all = categories.reduce(
    (sum, [, c]) => ({ hit: sum.hit + c.hit, total: sum.total + c.total }),
    { hit: 0, total: 0 },
  );
  const blind = s.blindSpots;
  const list = (ids: string[]) => (ids.length ? ids.join(', ') : 'none');
  return [
    `### Catalogue score: ${s.ok ? 'PASS' : 'FAIL'}`,
    '',
    '| Category | Recall |',
    '| --- | --- |',
    ...categories.map(([name, c]) => `| ${name} | ${cell(c)} |`),
    `| **in-matrix** | **${cell(all)}** |`,
    `| out-of-matrix (not gated) | ${cell(s.outOfMatrix)} |`,
    '',
    `- Controls with a violation: ${s.falsePositives}`,
    `- Missed in-matrix leaks: ${list(s.missed)}`,
    `- Entries not run: ${list(s.notRun)}`,
    `- Blind spot, not exercised: ${list(blind.notExercised)}`,
    `- Blind spot, missed as declared: ${list(blind.missedAsDeclared)}`,
    `- Blind spot, caught although declared: ${list(blind.caughtAlthoughDeclared)}`,
    '',
  ].join('\n');
}
