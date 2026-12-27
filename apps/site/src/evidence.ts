import { partText, type DataType, type FindingsJson } from '@canary-leak-gate/core';

export type Finding = FindingsJson['findings'][number];
export type SentRequest = FindingsJson['requests'][number];

export const DATA_TYPES: DataType[] = ['email', 'phone', 'sin', 'postal', 'name'];

const LABELS: Partial<Record<DataType, string>> = { sin: 'SIN', postal: 'postal code' };
export const typeLabel = (type: DataType): string => LABELS[type] ?? type;

/** What the inspector reads of a run; the paste box makes one of these. */
export type Evidence = Pick<FindingsJson, 'canaries' | 'strings' | 'requests'>;

/** The third parties of the policy, then any other host a finding names. */
export function vendorsOf(run: FindingsJson): { host: string; category: string }[] {
  const vendors = run.policy_rules.flatMap(({ host, category }) =>
    category ? [{ host, category }] : [],
  );
  for (const finding of run.findings) {
    const { host } = requestOf(run, finding);
    if (!vendors.some((v) => v.host === host)) vendors.push({ host, category: 'not listed' });
  }
  return vendors;
}

export function requestOf(run: Pick<Evidence, 'requests'>, finding: Finding): SentRequest {
  return run.requests.find((r) => r.id === finding.request_id)!;
}

export const findingsAt = (run: FindingsJson, host: string, type: DataType): Finding[] =>
  run.findings.filter((f) => f.canary_type === type && requestOf(run, f).host === host);

const HASHES: Record<string, string> = {
  md5: 'MD5',
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha512: 'SHA-512',
};

/** `form(type)`, or that wrapped in `hex(…)` or a hash name, then how a digest was written. */
function parseTransform(transform: string) {
  const [, wrap, form = 'typed', render = 'hex'] =
    /^(?:(hex|md5|sha1|sha256|sha512)\()?(.+?)\([a-z]+\)\)?(?: (\S+))?$/.exec(transform) ?? [];
  return { wrap, form, render };
}

export const requestsTo = (run: FindingsJson, host: string): number =>
  run.requests.filter((r) => r.host === host).length;

/** The one word of a matrix cell, given the number of requests captured to its host. */
export function cellWord(findings: Finding[], requests: number): string {
  const [first] = findings;
  if (!first) return requests === 0 ? 'not sent' : 'clean';
  if (first.location === 'prompt') return 'prompt';
  const { wrap } = parseTransform(first.transform);
  return wrap && HASHES[wrap] ? wrap : first.part;
}

/**
 * The text the raw offsets of a finding index into. A body is read as recorded: `partText` would
 * cut one whose decoded text is over 1 MiB when encoded again.
 */
export function sentText(request: SentRequest, finding: Finding): string {
  if (finding.part === 'body') return request.body_text ?? '';
  return partText(request, finding.part, finding.part_key);
}

export const contentType = (request: SentRequest): string =>
  partText(request, 'header', 'content-type') || 'none sent';

/** Where in a prompt a finding is. A top-level prompt string has no message and no role. */
export function promptPlace({ message_index, role }: Finding): string {
  const parts = [
    message_index === undefined ? '' : `message ${message_index}`,
    role === undefined ? '' : `role ${role}`,
  ];
  return parts.filter(Boolean).join(', ') || 'the match is in an AI prompt';
}

/** Text no typed form sends: the body was bytes, shown here decoded as UTF-8 with losses. */
export const isBinaryText = (text: string): boolean => /(?![\t\n\r])[\p{Cc}\ufffd]/u.test(text);

const LAYERS: Record<Finding['decode_chain'][number]['layer'], string> = {
  url: 'URL-encoded',
  form: 'Form-encoded',
  json: 'Written into a JSON string',
  base64: 'Base64-encoded',
  base64url: 'Base64url-encoded',
  hex: 'Hex-encoded',
};

export type Step = { label: string; value: string };

/** From the value the user typed, through each transform, to the bytes sent. */
export function chainSteps(run: Evidence, request: SentRequest, finding: Finding): Step[] {
  const canary = run.canaries.find((c) => c.type === finding.canary_type)!;
  const sent = sentText(request, finding);
  // The text each decode layer was found in, then the fully decoded one.
  const texts = [sent, ...finding.decode_chain.map((step) => run.strings[step.to]!)];
  const { wrap, form, render } = parseTransform(finding.transform);

  const steps: Step[] = [{ label: 'Typed into the form', value: canary.value }];
  const normalised = canary.normalised_forms.find((f) => f.form === form);
  if (form !== 'typed' && normalised) {
    steps.push({ label: `Normalised (${form})`, value: normalised.text });
  }
  if (wrap) {
    const label = HASHES[wrap] ? `${HASHES[wrap]} hash, written as ${render}` : 'Written as hex';
    steps.push({ label, value: texts.at(-1)!.slice(finding.decoded_start, finding.decoded_end) });
  }
  for (let i = finding.decode_chain.length - 1; i >= 0; i--) {
    const { layer, from } = finding.decode_chain[i]!;
    steps.push({ label: LAYERS[layer], value: texts[i]!.slice(...from) });
  }
  const where = finding.part === 'body' || finding.part === 'path' ? '' : ` ${finding.part_key}`;
  steps.push({
    label: `Sent in the ${finding.part}${where}`,
    value: sent.slice(finding.raw_start, finding.raw_end),
  });
  return steps;
}
