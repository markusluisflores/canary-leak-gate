import type { FindingsJson } from '@canary-leak-gate/core';
import { DATA_TYPES, requestOf, typeLabel } from '../evidence';
import { Icon } from './Icon';

const list = new Intl.ListFormat('en', { type: 'conjunction' });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function headline(run: FindingsJson): string {
  const { findings, requests } = run;
  if (findings.length === 0) {
    return `0 findings in ${count(requests.length, 'captured request')}: no planted value was found on its way to a host the policy does not allow.`;
  }
  const types = DATA_TYPES.filter((t) => findings.some((f) => f.canary_type === t));
  const hosts = new Set(findings.map((f) => requestOf(run, f).host));
  return `${count(findings.length, 'finding')}: planted ${list.format(types.map(typeLabel))} reached ${count(hosts.size, 'host')} the policy does not allow.`;
}

type Props = {
  run: FindingsJson;
  number: number;
  name: 'red' | 'green';
  onChange: (name: 'red' | 'green') => void;
};

export function Banner({ run, number, name, onChange }: Props) {
  const verdict = run.findings.length > 0 ? 'fail' : 'pass';
  const captured = `CI run #${number}`;
  return (
    <header className="banner">
      <p className="wordmark">Canary Leak Gate</p>
      <div className="toggle" role="group" aria-label="Run to replay">
        {(['red', 'green'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={name === option}
            onClick={() => onChange(option)}
          >
            {option === 'red' ? 'Red run' : 'Green run'}
          </button>
        ))}
      </div>
      <p className={`stamp ${verdict}`} data-testid="verdict" role="status">
        <Icon name={verdict} />
        {verdict.toUpperCase()}
      </p>
      <div className="summary">
        <h1>{headline(run)}</h1>
        <p>
          Captured by Playwright in{' '}
          {run.ci_run_url.startsWith('https://github.com/') ? (
            <a href={run.ci_run_url}>{captured}</a>
          ) : (
            captured
          )}{' '}
          on {run.started_at.slice(0, 10)}. Recording pending.
        </p>
        <p className="limit">Browser-side only: server-side forwarding is out of reach.</p>
        <p className="limit">The personal data is fake and the vendors are local stand-ins.</p>
      </div>
    </header>
  );
}
