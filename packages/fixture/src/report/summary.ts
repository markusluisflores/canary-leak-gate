import type { FindingsJson } from '@canary-leak-gate/core';

/** GitHub accepts 1 MiB of summary per step; the rows stop well short of it. */
const MAX_ROW_BYTES = 900 * 1024;

/** Parameter names, hosts and roles come from the page: none of it may act as markdown or HTML. */
const escape = (text: string) =>
  text
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_[\]|~]/g, '\\$&')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;');

/** A name long enough to fill the summary would push every other row out of it. */
const MAX_CELL = 200;
const cell = (text: string) =>
  escape(text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text);

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

type Finding = FindingsJson['findings'][number];

function location({ location, message_index, role }: Finding): string {
  if (location !== 'prompt' || message_index === undefined) return location;
  return `prompt, message ${message_index}${role === undefined ? '' : ` (${role})`}`;
}

/** The findings as table rows, identical ones counted together. */
function rows({ findings, requests }: FindingsJson): string[] {
  const hosts = new Map(requests.map((r) => [r.id, r.host]));
  const counts = new Map<string, number>();
  for (const f of findings) {
    const cells = [
      hosts.get(f.request_id) ?? '',
      f.canary_type,
      f.transform,
      `${f.part} ${f.part_key}`.trim(),
      location(f),
    ];
    const row = `| ${cells.map(cell).join(' | ')} |`;
    counts.set(row, (counts.get(row) ?? 0) + 1);
  }
  return [...counts].map(([row, n]) => `${row} ${n} |`);
}

function catalogueLines(results: NonNullable<FindingsJson['catalogue_results']>): string[] {
  const named = (label: string, keep: (r: (typeof results)[number]) => boolean) => {
    const ids = results.filter(keep).map((r) => escape(r.entry_id));
    return ids.length ? [`- ${label} (${ids.length}): ${ids.join(', ')}`] : [];
  };
  const failed = results.filter((r) => r.result === 'fail').length;
  return [
    '### Catalogue',
    '',
    `${results.length} entries, ${failed} failed.`,
    '',
    ...named('Failed', (r) => r.result === 'fail'),
    ...named('Blind spot, not exercised', (r) => r.outcome === 'notExercised'),
    ...named('Blind spot, missed as declared', (r) => r.outcome === 'missedAsDeclared'),
    ...named('Blind spot, caught although declared', (r) => r.outcome === 'caughtAlthoughDeclared'),
    ...named('Not run', (r) => r.kind === 'unrealisable'),
  ];
}

/** The markdown written to `GITHUB_STEP_SUMMARY`. */
export function toJobSummary(f: FindingsJson): string {
  const lines = [
    '## Canary Leak Gate',
    '',
    f.findings.length
      ? `${count(f.findings.length, 'violation')} in ${count(f.requests.length, 'request')}.`
      : `No violations in ${count(f.requests.length, 'request')}.`,
    '',
  ];
  if (f.findings.length) {
    lines.push('| Host | Data type | Transform | Where | Location | Count |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    const all = rows(f);
    const encoder = new TextEncoder();
    let bytes = 0;
    let shown = 0;
    for (const row of all) {
      bytes += encoder.encode(row).length + 1;
      if (bytes > MAX_ROW_BYTES) break;
      lines.push(row);
      shown++;
    }
    if (shown < all.length) lines.push('', `${all.length - shown} more rows not shown.`);
    lines.push('');
  }
  if (f.catalogue_results) lines.push(...catalogueLines(f.catalogue_results), '');
  return lines.join('\n');
}
