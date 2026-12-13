import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED = ['catalogue/DISPATCH.md', 'catalogue/entries', 'catalogue/holdout.sha256'];

/** The first commit that touched a path, oldest first, or undefined. */
function firstCommit(cwd: string, path: string): string | undefined {
  const out = execFileSync('git', ['log', '--reverse', '--topo-order', '--format=%H', '--', path], {
    cwd,
    encoding: 'utf8',
  });
  return out.split('\n')[0] || undefined;
}

function isAncestor(cwd: string, a: string, b: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', a, b], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The catalogue must be committed strictly before the first detector commit (AC1). */
export function checkOrder(cwd: string = process.cwd()): { ok: boolean; detail: string } {
  const core = firstCommit(cwd, 'packages/core');
  if (!core) return { ok: true, detail: 'no packages/core commit yet' };
  for (const path of REQUIRED) {
    const commit = firstCommit(cwd, path);
    if (!commit) return { ok: false, detail: `${path} has never been committed` };
    if (commit === core || !isAncestor(cwd, commit, core))
      return { ok: false, detail: `${path} (${commit}) does not precede packages/core (${core})` };
  }
  return { ok: true, detail: `catalogue precedes packages/core (${core})` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkOrder();
  process.stdout.write(`${result.detail}\n`);
  process.exitCode = result.ok ? 0 : 1;
}
