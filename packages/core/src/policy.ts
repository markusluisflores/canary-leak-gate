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

/**
 * The strings a chat request puts to a model: what is under `messages[].content`, `prompt` and
 * `input` of a JSON body (seed 4.7). Empty for any other body.
 */
function promptStrings(req: RequestRecord): Set<string> {
  const strings = new Set<string>();
  let body: unknown;
  try {
    body = JSON.parse(partText(req, 'body', ''));
  } catch {
    return strings;
  }
  if (!isRecord(body)) return strings;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  // A stack, not recursion: how deep a body nests is up to whoever sent it.
  const pending: unknown[] = [
    body.prompt,
    body.input,
    ...messages.map((message) => (isRecord(message) ? message.content : undefined)),
  ];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') strings.add(value);
    else if (typeof value === 'object' && value !== null) {
      for (const child of Object.values(value)) pending.push(child);
    }
  }
  return strings;
}

/**
 * The findings of one request that the policy does not allow. For a host tagged `ai`, a finding in
 * a JSON string that the chat request puts to the model is located `prompt`. The label goes by the
 * string's text, so a copy of a whole prompt string elsewhere in the body is labelled too.
 */
export function evaluate(policy: Policy, req: RequestRecord, findings: Finding[]): Violation[] {
  const rule = ruleFor(policy, req.host);
  const denied = findings.filter((finding) => !rule?.allow.includes(finding.canaryType));
  const prompts =
    rule?.category === 'ai' && denied.length > 0 ? promptStrings(req) : new Set<string>();
  return denied.map((finding) => {
    // Only a JSON body has prompts, and there the first layer is always the string literal.
    const literal = finding.part === 'body' ? finding.chain[0]?.to : undefined;
    const inPrompt = literal !== undefined && prompts.has(literal);
    return { ...finding, rule: rule?.host ?? null, location: inPrompt ? 'prompt' : 'plain' };
  });
}
