// `npm run evidence:pull -- <red-run-id> <green-run-id> <catalogue-run-id>` downloads each run's
// findings JSON with `gh`, checks it, and writes it with the run's number and URL to
// `apps/site/src/data/`, recording the ids in `evidence.json`. All three are checked first, so a
// bad run writes nothing. Commit the result in a pull request.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FindingsJson } from '../packages/core/src';
import { validateFindings } from '../packages/fixture/src/report/json';

export type Kind = 'red' | 'green' | 'catalogue';
export type Ids = Record<Kind, string>;
export type Run = {
  number: number;
  url: string;
  conclusion: string;
  workflowName: string;
  headSha: string;
  findings: unknown;
};

/** What each run must show to be the one named: a swapped id would publish the wrong numbers. */
const EXPECTED: Record<
  Kind,
  { workflow: string; conclusion: string; shows: (f: FindingsJson) => boolean }
> = {
  red: {
    workflow: 'Gate',
    conclusion: 'failure',
    shows: (f) => f.findings.length > 0 && !f.catalogue_results,
  },
  green: {
    workflow: 'Gate',
    conclusion: 'success',
    shows: (f) => f.findings.length === 0 && !f.catalogue_results,
  },
  catalogue: {
    workflow: 'Catalogue',
    conclusion: 'success',
    shows: (f) => f.catalogue_results !== undefined,
  },
};

export function pullEvidence(
  ids: Ids,
  { root, fetchRun }: { root: string; fetchRun: (id: string) => Run },
): void {
  const pulled = (Object.keys(EXPECTED) as Kind[]).map((kind) => {
    const run = fetchRun(ids[kind]);
    const problems = validateFindings(run.findings);
    if (problems.length)
      throw new Error(`${kind}: findings JSON fails the schema: ${problems.join('; ')}`);
    const want = EXPECTED[kind];
    const findings = run.findings as FindingsJson;
    if (run.workflowName !== want.workflow)
      throw new Error(
        `${kind}: run ${ids[kind]} is of workflow ${run.workflowName}, not ${want.workflow}`,
      );
    // The artifact must be the one this run wrote, or it would be published under the wrong link.
    if (findings.run_id !== ids[kind])
      throw new Error(`${kind}: findings have run_id ${findings.run_id}, not ${ids[kind]}`);
    if (findings.git_sha !== run.headSha)
      throw new Error(
        `${kind}: findings have git_sha ${findings.git_sha}, the run is of ${run.headSha}`,
      );
    if (run.conclusion !== want.conclusion || !want.shows(findings))
      throw new Error(`${kind}: run ${ids[kind]} (${run.conclusion}) is not a ${kind} run`);
    return { kind, run };
  });

  const out = join(root, 'apps', 'site', 'src', 'data');
  mkdirSync(out, { recursive: true });
  const runs: Record<string, { id: string; number: number; url: string }> = {};
  for (const { kind, run } of pulled) {
    writeFileSync(join(out, `${kind}.json`), `${JSON.stringify(run.findings)}\n`);
    runs[kind] = { id: ids[kind], number: run.number, url: run.url };
  }
  writeFileSync(join(out, 'runs.json'), `${JSON.stringify(runs, null, 2)}\n`);
  writeFileSync(join(root, 'evidence.json'), `${JSON.stringify(ids, null, 2)}\n`);
}

/** One run through the GitHub CLI: its details, and the `findings.json` it uploaded. */
function fromGitHub(id: string): Run {
  const gh = (...args: string[]) => execFileSync('gh', args, { encoding: 'utf8' });
  const fields = 'number,url,conclusion,workflowName,headSha';
  const view = JSON.parse(gh('run', 'view', id, '--json', fields)) as Omit<Run, 'findings'>;
  const dir = mkdtempSync(join(tmpdir(), 'evidence-'));
  try {
    gh('run', 'download', id, '--name', 'findings', '--dir', dir);
    return { ...view, findings: JSON.parse(readFileSync(join(dir, 'findings.json'), 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const [red, green, catalogue] = args;
  if (args.length !== 3 || !args.every((id) => /^\d+$/.test(id))) {
    process.stderr.write('usage: npm run evidence:pull -- <red-id> <green-id> <catalogue-id>\n');
    process.exitCode = 2;
  } else {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    pullEvidence(
      { red: red!, green: green!, catalogue: catalogue! },
      { root, fetchRun: fromGitHub },
    );
    process.stdout.write('evidence written to apps/site/src/data/\n');
  }
}
