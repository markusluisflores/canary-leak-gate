import type { DataType, FindingsJson } from '@canary-leak-gate/core';
import { Fragment } from 'react';
import { cellWord, DATA_TYPES, findingsAt, requestsTo, typeLabel, vendorsOf } from '../evidence';
import { Icon } from './Icon';

export type Cell = { host: string; type: DataType };

type Props = {
  run: FindingsJson;
  selected: Cell | null;
  onSelect: (cell: Cell, byPointer: boolean) => void;
};

/** A long host name may break after its dots. */
const breakable = (host: string) =>
  host.split('.').map((label, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          .<wbr />
        </>
      )}
      {label}
    </Fragment>
  ));

export function Matrix({ run, selected, onSelect }: Props) {
  const vendors = vendorsOf(run);
  return (
    <section id="matrix" className="matrix" aria-labelledby="matrix-title">
      <h2 id="matrix-title">What reached which third party</h2>
      <div className="scroll">
        <table data-testid="matrix">
          <thead>
            <tr>
              <td />
              {vendors.map(({ host, category }) => (
                <th key={host} scope="col">
                  {category}
                  <span className="host">{breakable(host)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DATA_TYPES.map((type) => (
              <tr key={type}>
                <th scope="row">{typeLabel(type)}</th>
                {vendors.map(({ host, category }) => {
                  const findings = findingsAt(run, host, type);
                  const requests = requestsTo(run, host);
                  const word = cellWord(findings, requests);
                  const verdict = findings.length > 0 ? 'fail' : requests > 0 ? 'pass' : 'none';
                  return (
                    <td key={host}>
                      <button
                        type="button"
                        className={`cell ${verdict}`}
                        aria-label={`${typeLabel(type)} to ${host} (${category}): ${word}`}
                        aria-pressed={selected?.host === host && selected.type === type}
                        aria-controls="inspector"
                        // A click from the keyboard has a detail of 0.
                        onClick={(event) => onSelect({ host, type }, event.detail > 0)}
                      >
                        <Icon name={verdict} />
                        {word}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
