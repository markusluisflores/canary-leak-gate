/** A cross for a failure, a tick for a pass. The word beside it carries the meaning too. */
export function Icon({ name }: { name: 'fail' | 'pass' }) {
  return (
    <svg data-icon={name} viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true">
      <path
        d={name === 'fail' ? 'M3 3l10 10M13 3L3 13' : 'M2 9l4 4 8-10'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
    </svg>
  );
}
