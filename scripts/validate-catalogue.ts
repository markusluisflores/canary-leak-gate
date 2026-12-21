import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import { parse } from 'yaml';

export type TransformStep = { op: string; args?: Record<string, unknown> };
export type CatalogueEntry = {
  id: string;
  kind: 'leak' | 'control' | 'blind_spot' | 'unrealisable';
  category: string;
  vendor: string;
  dataType: 'email' | 'phone' | 'sin' | 'postal' | 'name';
  transport: 'sendBeacon' | 'fetch' | 'fetchKeepalive' | 'xhr' | 'image';
  bodyType: 'string' | 'blob' | 'file' | 'arraybuffer' | 'formdata' | 'urlsearchparams' | 'none';
  part: 'path' | 'query' | 'header' | 'cookie' | 'body';
  partKey: string;
  transform: TransformStep[];
  expected: 'finding' | 'none' | 'miss';
  expectedHost: string;
  source: string;
  via?: 'webSocket' | 'serviceWorker' | 'webWorker' | 'fetchLater' | 'serverForward' | 'unload';
  note?: string;
};

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, '..', 'catalogue', 'schema.json'), 'utf8'));
const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);

/** The host of each vendor, as in the table in catalogue/DISPATCH.md. */
const VENDOR_HOSTS: Record<string, string> = {
  firstparty: 'api.prequal.localhost',
  analytics: 'analytics.metricly.localhost',
  adpixel: 'pixel.adco.localhost',
  sessionreplay: 'replay.sessioncam.localhost',
  errorreporter: 'errors.bugtrail.localhost',
  aichat: 'chat.helpbot.localhost',
};

function vendorHost(e: CatalogueEntry): string[] {
  const host = VENDOR_HOSTS[e.vendor];
  return e.expectedHost === host
    ? []
    : [`${e.id}: expectedHost for vendor "${e.vendor}" must be ${host}`];
}

/** Combinations no browser can produce; blind spots may describe them. */
function realisability(e: CatalogueEntry): string[] {
  if (e.kind === 'blind_spot' || e.kind === 'unrealisable') return [];
  const errors: string[] = [];
  if ((e.part === 'body') !== (e.bodyType !== 'none'))
    errors.push(`${e.id}: part "body" and a bodyType other than "none" go together`);
  if (e.transport === 'image' && (e.part === 'body' || e.part === 'header'))
    errors.push(`${e.id}: an image request has no body or custom header`);
  if (e.transport === 'sendBeacon' && e.part === 'header')
    errors.push(`${e.id}: sendBeacon cannot set headers`);
  if (e.kind === 'leak' && e.part === 'cookie')
    errors.push(`${e.id}: no third-party cookie carries page data in this demo`);
  return errors;
}

/** Schema and per-entry rules for one file's worth of entries. */
export function validateEntries(entries: unknown): string[] {
  if (!validate(entries)) {
    return (validate.errors ?? []).map((err) => {
      const extra = err.params.missingProperty ?? err.params.additionalProperty ?? '';
      return `${err.instancePath || '/'} ${err.message} ${extra}`.trim();
    });
  }
  return (entries as CatalogueEntry[]).flatMap((e) => [...vendorHost(e), ...realisability(e)]);
}

function load(dir: string, errors: string[]): CatalogueEntry[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.yml'))
    .sort()
    .flatMap((file) => {
      const entries: unknown = parse(readFileSync(join(dir, file), 'utf8'));
      const problems = validateEntries(entries);
      errors.push(...problems.map((p) => `${file}: ${p}`));
      return problems.length ? [] : (entries as CatalogueEntry[]);
    });
}

export function validateCatalogue(dir: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const main = load(join(dir, 'entries'), errors);
  const outOfMatrix = load(join(dir, 'out-of-matrix'), errors);

  const seen = new Set<string>();
  for (const { id } of [...main, ...outOfMatrix]) {
    if (seen.has(id)) errors.push(`duplicate id ${id}`);
    seen.add(id);
  }

  const leaks = main.filter((e) => e.kind === 'leak').length;
  const controls = main.filter((e) => e.kind === 'control').length;
  const shapes = main.filter((e) => e.category === 'vendor-shape').length;
  if (leaks < 12) errors.push(`need at least 12 leaks, found ${leaks}`);
  if (controls < 8) errors.push(`need at least 8 controls, found ${controls}`);
  if (shapes < 4) errors.push(`need at least 4 cited vendor shapes, found ${shapes}`);
  const adversarial = outOfMatrix.filter((e) => e.kind === 'leak').length;
  if (adversarial < 4 || adversarial > 6 || adversarial !== outOfMatrix.length)
    errors.push(`out-of-matrix must be 4 to 6 leaks, found ${outOfMatrix.length}`);

  return { ok: errors.length === 0, errors };
}

/** Messages here never name an id: --file is run on the sealed set. */
function validateFile(path: string): { summary: string; errors: string[] } {
  const entries: unknown = parse(readFileSync(path, 'utf8'));
  const errors = validateEntries(entries);
  const list = Array.isArray(entries) ? (entries as Partial<CatalogueEntry>[]) : [];
  if (!errors.length && new Set(list.map((e) => e.id)).size !== list.length)
    errors.push('duplicate id in the file');
  return { summary: `${list.length} entries`, errors };
}

function run(args: string[]): { summary: string; errors: string[] } {
  const [flag, path] = args;
  if (!args.length)
    return {
      summary: 'catalogue',
      errors: validateCatalogue(join(here, '..', 'catalogue')).errors,
    };
  if (args.length === 2 && flag === '--file' && path) return validateFile(path);
  return { summary: '', errors: ['usage: validate-catalogue.ts [--file <path>]'] };
}

// CLI: validate the repository catalogue, or one file with --file (used for the sealed set).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { summary, errors } = run(process.argv.slice(2));
  process.stdout.write(errors.length ? `${errors.join('\n')}\n` : `${summary}: ok\n`);
  process.exitCode = errors.length ? 1 : 0;
}
