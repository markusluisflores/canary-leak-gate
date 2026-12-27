import type { ReactNode } from 'react';

/** A link only to GitHub: the URLs come from run data, so anything else is shown as text. */
export function GitHubLink({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith('https://github.com/') ? <a href={href}>{children}</a> : <>{children}</>;
}
