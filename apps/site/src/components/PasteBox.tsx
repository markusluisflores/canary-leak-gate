import { loadPolicy, type FindingsJson } from '@canary-leak-gate/core';
import { useMemo, useState } from 'react';
import policyText from '../../../../privacy.policy.yml?raw';
import { typeLabel } from '../evidence';
import { scanPasted, type Scanned } from '../paste/scan';
import { Icon } from './Icon';
import { Inspector } from './Inspector';

const policy = loadPolicy(policyText);
// A request can repeat one value thousands of times, and each finding shows the whole text.
const SHOWN = 10;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summary(result: Scanned): string {
  if (!result.ok) return result.error;
  const { host, allowed, run } = result;
  const denied = run.findings.length;
  if (denied > 0) {
    return `FAIL: ${count(denied, 'finding')}. The policy does not allow ${host} to receive ${denied === 1 ? 'it' : 'them'}.`;
  }
  if (allowed > 0) {
    return `PASS: No violation. ${count(allowed, 'planted value')} found, and the policy allows ${host} to receive ${allowed === 1 ? 'it' : 'them'}.`;
  }
  return `PASS: No planted value was found in this request to ${host}.`;
}

function Results({ result }: { result: Scanned | null }) {
  const findings = result?.ok ? result.run.findings : [];
  // An error is not a verdict.
  const verdict = result?.ok ? (findings.length > 0 ? 'fail' : 'pass') : null;
  return (
    <div data-testid="paste-results">
      <p role="status" className={verdict ? `verdict ${verdict}` : undefined}>
        {verdict && <Icon name={verdict} />}
        {result && <span>{summary(result)}</span>}
      </p>
      {result?.ok &&
        findings.slice(0, SHOWN).map((finding, i) => (
          <div key={i} className="finding">
            <p className="finding-title">
              {typeLabel(finding.canary_type)} in the{' '}
              {[finding.part, finding.part_key].filter(Boolean).join(' ')}: {finding.transform}
            </p>
            <Inspector run={result.run} finding={finding} />
          </div>
        ))}
      {findings.length > SHOWN && (
        <p>
          The first {SHOWN} of {findings.length} findings are shown.
        </p>
      )}
    </div>
  );
}

export function PasteBox({ canaries }: { canaries: FindingsJson['canaries'] }) {
  const [text, setText] = useState('');
  // The text as last scanned; the result follows the run whose values are being looked for.
  const [scanned, setScanned] = useState<string | null>(null);
  // Not on every keystroke: a large request takes a while to scan and to draw.
  const results = useMemo(
    () => <Results result={scanned === null ? null : scanPasted(scanned, canaries, policy)} />,
    [scanned, canaries],
  );

  return (
    <section id="try" className="panel paste" aria-labelledby="try-title">
      <h2 id="try-title">Try the detector</h2>
      <p>
        It runs in this page: nothing is sent or stored. It looks only for the planted values of the
        run shown above, so paste throwaway values only.
      </p>
      <dl>
        {canaries.map(({ type, value }) => (
          <div key={type}>
            <dt>{typeLabel(type)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <label htmlFor="paste">Request to scan</label>
      <textarea
        id="paste"
        rows={7}
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={'POST /collect HTTP/1.1\nHost: pixel.adco.localhost\n\nem=…\n\nor a URL'}
      />
      <button type="button" onClick={() => setScanned(text)}>
        Scan
      </button>
      {results}
    </section>
  );
}
