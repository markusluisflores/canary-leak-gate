import type { HostRule, Violation } from './policy';
import type { Canary, DataType, Part, RequestRecord } from './types';

// The published shape of a run (seed 7.3), written by the fixture's reporter and read by the
// scorer and the site. `packages/fixture/src/report/findings.schema.json` is its schema.

export type CatalogueResult = {
  entryId: string;
  kind: 'leak' | 'control' | 'blind_spot' | 'unrealisable';
  expected: 'finding' | 'none' | 'miss';
  /** `finding` means a policy violation on the entry's `expectedHost`. */
  actual: 'finding' | 'none';
  /** The vendor sink has a record on the entry's `expectedHost`; meaningful for blind spots only. */
  reached: boolean;
  /** Blind spots only. None of the three fails the run. */
  outcome?: 'notExercised' | 'missedAsDeclared' | 'caughtAlthoughDeclared';
  result: 'pass' | 'fail';
};

export type FindingsJson = {
  schema_version: '1';
  run_id: string;
  git_sha: string;
  detector_version: string;
  /** SHA-256 of the parsed policy written as JSON, so comments and layout do not change it. */
  policy_hash: string;
  browser: string;
  started_at: string;
  ci_run_url: string;
  canaries: (Canary & { normalised_forms: { form: string; text: string }[] })[];
  requests: (Pick<RequestRecord, 'id' | 'host' | 'method' | 'url' | 'headers' | 'initiator'> & {
    /** The body as scanned, which the offsets of a body finding index into. */
    body_text?: string;
    truncated: boolean;
    /** The catalogue entry whose page load sent it; only on a catalogue run. */
    entry_id?: string;
  })[];
  /** Every decoded string of every chain, each once; a step's `to` is an index into this list. */
  strings: string[];
  /** The findings the policy does not allow. */
  findings: {
    request_id: string;
    part: Part;
    part_key: string;
    canary_type: DataType;
    transform: string;
    decode_chain: {
      layer: Violation['chain'][number]['layer'];
      from: [number, number];
      to: number;
    }[];
    raw_start: number;
    raw_end: number;
    decoded_start: number;
    decoded_end: number;
    location: Violation['location'];
    truncated: boolean;
    /** The pattern of the host rule that matched, or null if the host is unlisted. */
    rule: string | null;
    message_index?: number;
    role?: string;
  }[];
  policy_rules: HostRule[];
  catalogue_results?: (Omit<CatalogueResult, 'entryId'> & { entry_id: string })[];
};
