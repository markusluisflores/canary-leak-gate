import type { FindingsJson } from '@canary-leak-gate/core';
import { chainSteps, isBinaryText, requestOf, sentText, type Finding } from '../evidence';

export function Inspector({ run, finding }: { run: FindingsJson; finding: Finding }) {
  const request = requestOf(run, finding);
  const text = sentText(request, finding);
  return (
    <article className="finding">
      <dl>
        <dt>Request</dt>
        <dd>
          {request.method} {request.url}
        </dd>
        <dt>Host</dt>
        <dd>{request.host}</dd>
        <dt>Part</dt>
        <dd>
          {finding.part} {finding.part_key}
        </dd>
        <dt>Content type</dt>
        <dd>{request.headers['content-type'] ?? 'none sent'}</dd>
        {finding.location === 'prompt' && (
          <>
            <dt>AI prompt</dt>
            <dd>
              message {finding.message_index}, role {finding.role}
            </dd>
          </>
        )}
      </dl>
      <h3>Matched bytes</h3>
      {finding.part === 'body' && isBinaryText(text) && (
        <p>Binary body, shown decoded as text. These are not the bytes as sent.</p>
      )}
      <pre tabIndex={0}>
        {text.slice(0, finding.raw_start)}
        <mark>{text.slice(finding.raw_start, finding.raw_end)}</mark>
        {text.slice(finding.raw_end)}
      </pre>
      <h3>Decoding chain</h3>
      <ol aria-label="Decoding chain">
        {chainSteps(run, request, finding).map((step, i) => (
          <li key={i}>
            <span>{step.label}</span>
            <code>{step.value}</code>
          </li>
        ))}
      </ol>
    </article>
  );
}
