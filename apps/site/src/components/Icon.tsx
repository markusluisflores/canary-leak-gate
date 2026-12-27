const PATHS = { fail: 'M3 3l10 10M13 3L3 13', pass: 'M2 9l4 4 8-10', none: 'M3 8h10' };

/**
 * A cross for a failure, a tick for a pass, a dash where nothing was sent to scan. The word beside
 * it carries the meaning too.
 */
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg data-icon={name} viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true">
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}
