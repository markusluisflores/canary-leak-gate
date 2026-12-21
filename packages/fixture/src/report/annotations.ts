import type { FindingsJson } from '@canary-leak-gate/core';

/** GitHub keeps 10 error annotations per step and drops the rest without saying so. */
const MAX_ERRORS = 10;

/** As in the job summary: a longer name would flood the log and push the count off the line. */
const MAX_WHERE = 200;
const cut = (text: string) => (text.length > MAX_WHERE ? `${text.slice(0, MAX_WHERE)}…` : text);

// The escapes of GitHub's workflow commands: a page controls parts of both strings.
const data = (text: string) =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const property = (text: string) => data(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** One `::error` line per host, data type and transform, then a count of those left out. */
export function toAnnotations({ findings, requests }: FindingsJson): string[] {
  const hosts = new Map(requests.map((r) => [r.id, r.host]));
  const leaks = new Map<string, { where: string; times: number }>();
  for (const f of findings) {
    const title = `${hosts.get(f.request_id) ?? ''} ${f.canary_type} ${f.transform}`;
    const leak = leaks.get(title);
    if (leak) leak.times++;
    else leaks.set(title, { where: cut(`${f.part} ${f.part_key}`.trim()), times: 1 });
  }
  const lines = [...leaks]
    .slice(0, MAX_ERRORS)
    .map(
      ([title, { where, times }]) =>
        `::error title=${property(title)}::` +
        data(`first seen in ${where}; ${times} occurrence${times === 1 ? '' : 's'}`),
    );
  const left = leaks.size - lines.length;
  // A notice, because an eleventh error would be dropped.
  if (left > 0) lines.push(`::notice title=Canary Leak Gate::${left} more in the job summary`);
  return lines;
}
