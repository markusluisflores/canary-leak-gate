import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  isTruncated,
  normaliseForms,
  partText,
  type Canary,
  type CatalogueResult,
  type FindingsJson,
  type Policy,
  type RequestRecord,
  type Violation,
} from '@canary-leak-gate/core';
import { Ajv } from 'ajv';

export type RunInput = {
  runId: string;
  gitSha: string;
  ciRunUrl: string;
  /** ISO 8601. */
  startedAt: string;
  browser: string;
  policy: Policy;
  canaries: Canary[];
  /** Ids must be unique over the run: capture numbers them from `r1` in every context. */
  requests: (RequestRecord & {
    /** The catalogue entry whose page load sent it; a catalogue run sets this. */
    entryId?: string;
  })[];
  violations: Violation[];
  catalogueResults?: CatalogueResult[];
};

export type Observation = Omit<CatalogueResult, 'outcome' | 'result'>;

/**
 * What an observation means. A blind spot passes whatever it shows, but a finding for one that
 * reached no sink contradicts itself and is a fault in the harness. An `unrealisable` entry is not
 * run, so it has no outcome.
 */
export function catalogueResult(observed: Observation): CatalogueResult {
  const { entryId, kind, actual, reached } = observed;
  const base = { entryId, kind, expected: observed.expected, actual, reached };
  if (kind === 'unrealisable') return { ...base, result: 'pass' };
  if (kind !== 'blind_spot') {
    const wanted = kind === 'leak' ? 'finding' : 'none';
    return { ...base, result: actual === wanted ? 'pass' : 'fail' };
  }
  if (actual === 'finding' && !reached) {
    throw new Error(`${entryId}: harness error, a finding on a blind spot that reached no sink`);
  }
  const outcome = !reached
    ? 'notExercised'
    : actual === 'finding'
      ? 'caughtAlthoughDeclared'
      : 'missedAsDeclared';
  return { ...base, outcome, result: 'pass' };
}

const SCHEMA = JSON.parse(
  readFileSync(new URL('./findings.schema.json', import.meta.url), 'utf8'),
) as object;
const CORE = JSON.parse(
  readFileSync(new URL('../../../core/package.json', import.meta.url), 'utf8'),
) as { version: string };
const validate = new Ajv({ allErrors: true, strict: false }).compile(SCHEMA);

/** What `findings.schema.json` finds wrong with a value; empty if nothing. */
export function validateFindings(value: unknown): string[] {
  if (validate(value)) return [];
  return (validate.errors ?? []).map((error) => {
    const extra = error.params.missingProperty ?? error.params.additionalProperty ?? '';
    return `${error.instancePath || '/'} ${error.message} ${extra}`.trim();
  });
}

function checked(result: CatalogueResult) {
  const { entryId, ...rest } = catalogueResult(result);
  if (rest.outcome !== result.outcome || rest.result !== result.result) {
    throw new Error(`${entryId}: outcome or result does not follow from what was observed`);
  }
  return { entry_id: entryId, ...rest };
}

export function toFindingsJson(run: RunInput): FindingsJson {
  const ids = new Set<string>();
  for (const { id } of run.requests) {
    if (ids.has(id)) throw new Error(`request id ${id} is used twice`);
    ids.add(id);
  }

  // One decoded string can sit on thousands of findings, so each is written once.
  const strings = new Map<string, number>();
  const stored = (text: string) => {
    let at = strings.get(text);
    if (at === undefined) strings.set(text, (at = strings.size));
    return at;
  };

  const findings = run.violations.map((v): FindingsJson['findings'][number] => {
    if (!ids.has(v.requestId)) throw new Error(`violation of unlisted request ${v.requestId}`);
    return {
      request_id: v.requestId,
      part: v.part,
      part_key: v.partKey,
      canary_type: v.canaryType,
      transform: v.transform,
      decode_chain: v.chain.map(({ layer, from, to }) => ({ layer, from, to: stored(to) })),
      raw_start: v.rawStart,
      raw_end: v.rawEnd,
      decoded_start: v.decodedStart,
      decoded_end: v.decodedEnd,
      location: v.location,
      truncated: v.truncated,
      rule: v.rule,
      ...(v.messageIndex !== undefined && { message_index: v.messageIndex }),
      ...(v.role !== undefined && { role: v.role }),
    };
  });

  return {
    schema_version: '1',
    run_id: run.runId,
    git_sha: run.gitSha,
    detector_version: CORE.version,
    policy_hash: createHash('sha256').update(JSON.stringify(run.policy)).digest('hex'),
    browser: run.browser,
    started_at: run.startedAt,
    ci_run_url: run.ciRunUrl,
    canaries: run.canaries.map((c) => ({ ...c, normalised_forms: normaliseForms(c) })),
    requests: run.requests.map((req) => {
      const { id, host, method, url, headers, initiator, entryId } = req;
      const body = partText(req, 'body', '');
      return {
        id,
        host,
        method,
        url,
        headers,
        initiator,
        ...(body !== '' && { body_text: body }),
        truncated: isTruncated(req),
        ...(entryId !== undefined && { entry_id: entryId }),
      };
    }),
    strings: [...strings.keys()],
    findings,
    policy_rules: run.policy.hosts,
    ...(run.catalogueResults && { catalogue_results: run.catalogueResults.map(checked) }),
  };
}
