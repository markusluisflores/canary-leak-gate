import { adpixel } from './adpixel';
import { aichat } from './aichat';
import { analytics } from './analytics';
import { errorreporter } from './errorreporter';
import { firstparty } from './firstparty';
import { sessionreplay } from './sessionreplay';
import type { Vendor } from './types';

export type { Vendor };

/** The fake lender's own page host. It serves the form and records nothing. */
export const APP_HOST = 'app.prequal.localhost';

export const VENDORS: readonly Vendor[] = [
  firstparty,
  analytics,
  adpixel,
  sessionreplay,
  errorreporter,
  aichat,
];

export function vendorByName(name: string): Vendor | undefined {
  return VENDORS.find((v) => v.name === name);
}

/** Case-insensitive; a port or trailing dot is ignored. */
export function vendorByHost(host: string): Vendor | undefined {
  const bare = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return VENDORS.find((v) => v.host === bare);
}
