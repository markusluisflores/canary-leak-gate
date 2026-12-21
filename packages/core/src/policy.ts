import { parseDocument } from 'yaml';
import { FORM_NAMES } from './normalise';
import { partText } from './parts';
import type { DataType, Finding, RequestRecord } from './types';

// The published form of these rules is `policy.schema.json`. It is checked by hand here because a
// JSON Schema compiler builds code with `eval`, which the site's content security policy refuses.
// A test holds the two together.

export type HostRule = {
  /** Lowercase, without a trailing dot; a leading `*.` matches any name under the rest. */
  host: string;
  /** Free text, except `ai`, which turns on the prompt check. */
  category?: string;
  allow: DataType[];
  note?: string;
};

export type Policy = {
  version: 1;
  /** The canaries the suite plants. It allows nothing: only a host's `allow` does. */
  dataTypes: DataType[];
  default: 'deny';
  hosts: HostRule[];
};

/** A finding that the policy does not allow. */
export type Violation = Omit<Finding, 'location'> & {
  /** The pattern of the host entry that matched, or null if the host is unlisted. */
  rule: string | null;
  location: 'plain' | 'prompt';
  /** The place in `messages` of the message holding the value; only on a `prompt` violation. */
  messageIndex?: number;
  /** That message's `role`, if it is text; only on a `prompt` violation. */
  role?: string;
};

/** A policy file that cannot be used. The message starts with the key at fault. */
export class PolicyError extends Error {
  override name = 'PolicyError';
}

const DATA_TYPES = Object.keys(FORM_NAMES) as DataType[];
const HOST_PATTERN = /^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*\.?$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function fail(key: string, problem: string): never {
  throw new PolicyError(`${key}: ${problem}`);
}

function mapping(value: unknown, at: string, keys: string[]): Record<string, unknown> {
  if (!isRecord(value)) fail(at || 'policy', 'must be a mapping');
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail(at ? `${at}.${key}` : key, 'unknown key');
  }
  return value;
}

function list(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) fail(at, 'must be a list');
  return value;
}

function text(value: unknown, at: string): string {
  if (typeof value !== 'string') fail(at, 'must be text');
  return value;
}

function dataTypes(value: unknown, at: string): DataType[] {
  const items = list(value, at);
  return items.map((item, i) => {
    const type = DATA_TYPES.find((known) => known === item);
    if (!type) fail(`${at}[${i}]`, `must be one of ${DATA_TYPES.join(', ')}`);
    if (items.indexOf(item) !== i) fail(`${at}[${i}]`, 'is listed twice');
    return type;
  });
}

function hostRule(value: unknown, at: string): HostRule {
  const entry = mapping(value, at, ['host', 'category', 'allow', 'note']);
  const host = text(entry.host, `${at}.host`);
  if (!HOST_PATTERN.test(host)) {
    fail(`${at}.host`, 'must be a host name, optionally after `*.`, with no scheme or port');
  }
  return {
    host: host.toLowerCase().replace(/\.$/, ''),
    allow: dataTypes(entry.allow, `${at}.allow`),
    ...(entry.category !== undefined && { category: text(entry.category, `${at}.category`) }),
    ...(entry.note !== undefined && { note: text(entry.note, `${at}.note`) }),
  };
}

function readYaml(yamlText: string): unknown {
  const document = parseDocument(yamlText);
  // A warning, such as an unknown tag, means the file may not say what it seems to.
  const problem = document.errors[0] ?? document.warnings[0];
  if (problem) fail('policy', `invalid YAML: ${problem.message}`);
  try {
    return document.toJS() as unknown;
  } catch (error) {
    // An unresolved or over-used alias is only found when the document is built.
    return fail('policy', `invalid YAML: ${(error as Error).message}`);
  }
}

/** Reads and checks `privacy.policy.yml`; throws `PolicyError` for anything it does not expect. */
export function loadPolicy(yamlText: string): Policy {
  const root = mapping(readYaml(yamlText), '', ['version', 'dataTypes', 'default', 'hosts']);
  if (root.version !== 1) fail('version', 'must be 1');
  if (root.default !== 'deny') fail('default', 'must be deny');
  const planted = dataTypes(root.dataTypes, 'dataTypes');
  if (planted.length === 0) fail('dataTypes', 'must not be empty');
  const hosts = list(root.hosts, 'hosts').map((entry, i) => hostRule(entry, `hosts[${i}]`));
  hosts.forEach(({ host }, i) => {
    if (hosts.findIndex((other) => other.host === host) !== i) {
      fail(`hosts[${i}].host`, `${host} is listed twice`);
    }
  });
  return { version: 1, dataTypes: planted, default: 'deny', hosts };
}

/** The entry for a host: its own, else the wildcard with the longest suffix. */
function ruleFor({ hosts }: Policy, host: string): HostRule | undefined {
  const name = host.toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');
  const exact = hosts.find((rule) => rule.host === name);
  if (exact) return exact;
  return (
    hosts
      // `.adco.localhost` must have something before it, and that may not end in a dot.
      .filter(({ host: pattern }) => {
        if (!pattern.startsWith('*.')) return false;
        const suffix = pattern.slice(1);
        const under = name.slice(0, -suffix.length);
        return name.endsWith(suffix) && under !== '' && !under.endsWith('.');
      })
      .sort((a, b) => b.host.length - a.host.length)[0]
  );
}

/** Which message of a chat request a prompt string belongs to; empty for `prompt` and `input`. */
type Prompt = Pick<Violation, 'messageIndex' | 'role'>;

/**
 * Every string value of valid JSON replaced by its number, and where each one was. Read by hand: a
 * regular expression for a string literal is one that code scanning holds to be open to backtracking.
 */
function numberStrings(text: string) {
  const literals: { from: number; source: string }[] = [];
  let numbered = '';
  let copied = 0;
  for (let open = text.indexOf('"'); open >= 0;) {
    let close = open + 1;
    while (close < text.length && text[close] !== '"') close += text[close] === '\\' ? 2 : 1;
    let after = close + 1;
    while (' \t\r\n'.includes(text[after] ?? 'end')) after++;
    // A key is followed by a colon, and stays as it is.
    if (text[after] !== ':') {
      const source = text.slice(open, close + 1);
      const at = literals.push({ from: open + 1, source }) - 1;
      numbered += `${text.slice(copied, open)}"${at}"`;
      copied = close + 1;
    }
    open = text.indexOf('"', close + 1);
  }
  return { numbered: numbered + text.slice(copied), literals };
}

/**
 * The strings a chat request puts to a model: what is under `messages[].content`, `prompt` and
 * `input` of a JSON body (seed 4.7), each by the offset of its text in the body, which is where the
 * finding's JSON step starts. Empty for any other body.
 */
function promptStrings(req: RequestRecord): Map<number, Prompt> {
  const found = new Map<number, Prompt>();
  const text = partText(req, 'body', '');
  try {
    JSON.parse(text);
  } catch {
    return found;
  }
  // A parsed value has no position, so every string value is first replaced by its number.
  const { numbered, literals } = numberStrings(text);
  const body = JSON.parse(numbered) as unknown;
  if (!isRecord(body)) return found;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  // A stack, not recursion: how deep a body nests is up to whoever sent it.
  const pending: [unknown, Prompt][] = [
    [body.prompt, {}],
    [body.input, {}],
  ];
  messages.forEach((message, messageIndex) => {
    if (!isRecord(message)) return;
    const { content, role } = message;
    const name =
      typeof role === 'string' ? (JSON.parse(literals[Number(role)]!.source) as string) : undefined;
    pending.push([content, { messageIndex, ...(name !== undefined && { role: name }) }]);
  });
  while (pending.length > 0) {
    const [value, prompt] = pending.pop()!;
    if (typeof value === 'string') found.set(literals[Number(value)]!.from, prompt);
    else if (typeof value === 'object' && value !== null) {
      for (const child of Object.values(value)) pending.push([child, prompt]);
    }
  }
  return found;
}

/**
 * The findings of one request that the policy does not allow. For a host tagged `ai`, a finding in
 * a JSON string that the chat request puts to the model is located `prompt`, with the message that
 * holds it. The label goes by the string's position, so a copy of it elsewhere stays `plain`.
 */
export function evaluate(policy: Policy, req: RequestRecord, findings: Finding[]): Violation[] {
  const rule = ruleFor(policy, req.host);
  const denied = findings.filter((finding) => !rule?.allow.includes(finding.canaryType));
  const prompts =
    rule?.category === 'ai' && denied.length > 0 ? promptStrings(req) : new Map<number, Prompt>();
  return denied.map((finding) => {
    // Only a JSON body has prompts, and there the first layer is always the string literal.
    const step = finding.part === 'body' ? finding.chain[0] : undefined;
    const prompt = step?.layer === 'json' ? prompts.get(step.from[0]) : undefined;
    const location: Violation['location'] = prompt ? 'prompt' : 'plain';
    return { ...finding, rule: rule?.host ?? null, location, ...prompt };
  });
}
