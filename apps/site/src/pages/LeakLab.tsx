import type { FindingsJson } from '@canary-leak-gate/core';
import { useEffect, useState } from 'react';
import policy from '../../../../privacy.policy.yml?raw';
import { Banner } from '../components/Banner';
import { Inspector } from '../components/Inspector';
import { Matrix, type Cell } from '../components/Matrix';
import { loadRuns, runNumber } from '../data/load';
import { findingsAt, requestsTo, typeLabel } from '../evidence';

const runs = loadRuns();

function CellDetail({ run, cell }: { run: FindingsJson; cell: Cell }) {
  const findings = findingsAt(run, cell.host, cell.type);
  const requests = requestsTo(run, cell.host);
  return (
    <>
      <h2>
        {typeLabel(cell.type)} to {cell.host}
      </h2>
      {requests === 0 ? (
        <p>No request to this host was captured, so nothing was scanned.</p>
      ) : findings.length === 0 ? (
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
  const [selected, setSelected] = useState<(Cell & { byPointer: boolean }) | null>(null);
  const run = runs[name];
  const count = selected ? findingsAt(run, selected.host, selected.type).length : 0;

  // The browser looks for the fragment before React has rendered the section it names.
  useEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);

  // In one column the inspector is below the matrix, out of sight of the cell just picked. A keyboard
  // selection does not scroll: that would take the focused cell out of view.
  useEffect(() => {
    // The same width as the two-column rule in theme.css.
    if (selected?.byPointer && !matchMedia('(min-width: 68rem)').matches) {
      document.getElementById('inspector')!.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);
  return (
    <main>
      <Banner run={run} number={runNumber(name)} name={name} onChange={setName} />
      <p className="visually-hidden" role="status" data-testid="selection-status">
        {selected &&
          `${typeLabel(selected.type)} to ${selected.host}: ${count} ${count === 1 ? 'finding' : 'findings'}`}
      </p>
      <div className="lab">
        <Matrix
          run={run}
          selected={selected}
          onSelect={(cell, byPointer) => setSelected({ ...cell, byPointer })}
        />
        <section id="inspector" className="inspector" aria-label="Inspector">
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
