// Run by differential.spec.ts both in Node and, bundled, in Chromium (AC8).
import {
  evaluate,
  loadPolicy,
  normaliseForms,
  reportFindings,
  reportRequest,
  scan,
  type Canary,
  type RequestRecord,
  type Violation,
} from '../src';

export type Input = {
  policy: string;
  canaries: Canary[];
  requests: (Omit<RequestRecord, 'bodyBytes' | 'bodyText'> & { body?: string })[];
};

const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);

export function findingsJson(input: string): string {
  const { policy: yaml, canaries, requests } = JSON.parse(input) as Input;
  const policy = loadPolicy(yaml);
  const records = requests.map(({ body, ...req }): RequestRecord => ({
    ...req,
    ...(body !== undefined && { bodyBytes: new TextEncoder().encode(body) }),
  }));
  const violations = records.flatMap((req, order) =>
    evaluate(policy, req, scan(req, canaries)).map((v) => ({ order, v })),
  );
  const key = ({ v }: { v: Violation }) =>
    [v.part, v.partKey, v.canaryType, v.transform].join('\0');
  violations.sort(
    (a, b) =>
      compare(a.order, b.order) || compare(a.v.rawStart, b.v.rawStart) || compare(key(a), key(b)),
  );
  return JSON.stringify({
    canaries: canaries.map((c) => ({ ...c, normalised_forms: normaliseForms(c) })),
    requests: records.map(reportRequest),
    policy_rules: policy.hosts,
    ...reportFindings(violations.map(({ v }) => v)),
  });
}
