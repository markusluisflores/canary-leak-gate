import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED = ['catalogue/DISPATCH.md', 'catalogue/entries', 'catalogue/holdout.sha256'];

/** Rewriting the hold-out hash after the detector exists would unseal it. */
const FROZEN = 'catalogue/holdout.sha256';

/** Commits that touched a path, newest first; no commit precedes its own descendants. */
function commits(cwd: string, path: string, ...flags: string[]): string[] {
  const out = execFileSync('git', ['log', '--topo-order', '--format=%H', ...flags, '--', path], {
    cwd,
    encoding: 'utf8',
  });
  return out.split('\n').filter(Boolean);
}

function isAncestor(cwd: string, a: string, b: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', a, b], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The catalogue must be committed strictly before every detector commit (AC1). */
export function checkOrder(cwd: string = process.cwd()): { ok: boolean; detail: string } {
  // --full-history: history simplification would hide commits made on merged side branches.
  const core = commits(cwd, 'packages/core', '--full-history');
  if (!core.length) return { ok: true, detail: 'no packages/core commit yet' };
  for (const path of REQUIRED) {
    const history = commits(cwd, path);
    // The frozen hash counts from its last change, the other paths from their first.
    const commit = path === FROZEN ? history[0] : history.at(-1);
    if (!commit) return { ok: false, detail: `${path} has never been committed` };
    const early = core.find((c) => c === commit || !isAncestor(cwd, commit, c));
    if (early)
      return { ok: false, detail: `${path} (${commit}) does not precede packages/core (${early})` };
  }
  return { ok: true, detail: `catalogue precedes all ${core.length} packages/core commits` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkOrder();
  process.stdout.write(`${result.detail}\n`);
  process.exitCode = result.ok ? 0 : 1;
}
