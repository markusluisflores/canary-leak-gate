import type { FindingsJson } from '@canary-leak-gate/core';
import { useState } from 'react';
import policy from '../../../../privacy.policy.yml?raw';
import { Banner } from '../components/Banner';
import { Inspector } from '../components/Inspector';
import { Matrix, type Cell } from '../components/Matrix';
import { loadRuns, runNumber } from '../data/load';
import { findingsAt, typeLabel } from '../evidence';

const runs = loadRuns();

function CellDetail({ run, cell }: { run: FindingsJson; cell: Cell }) {
  const findings = findingsAt(run, cell.host, cell.type);
  const requests = run.requests.filter((r) => r.host === cell.host).length;
  return (
    <>
      <h2>
        {typeLabel(cell.type)} to {cell.host}
      </h2>
      {findings.length === 0 ? (
        <p>
          No planted {typeLabel(cell.type)} was found in {requests}{' '}
          {requests === 1 ? 'request' : 'requests'} captured to this host.
        </p>
      ) : (
        findings.map((finding, i) => <Inspector key={i} run={run} finding={finding} />)
      )}
    </>
  );
}

export function LeakLab() {
  const [name, setName] = useState<'red' | 'green'>('red');
  const [selected, setSelected] = useState<Cell | null>(null);
  const run = runs[name];
  return (
    <main>
      <Banner run={run} number={runNumber(name)} name={name} onChange={setName} />
      <div className="lab">
        <Matrix run={run} selected={selected} onSelect={setSelected} />
        <section id="inspector" className="inspector" aria-label="Inspector" aria-live="polite">
          {selected ? (
            <CellDetail run={run} cell={selected} />
          ) : (
            <p>Pick a cell in the matrix to see the bytes that were sent.</p>
          )}
        </section>
      </div>
      <section id="policy" className="policy" aria-label="Policy">
        <details>
          <summary>The policy both runs were judged by: privacy.policy.yml</summary>
          <pre tabIndex={0}>{policy}</pre>
        </details>
      </section>
    </main>
  );
}
