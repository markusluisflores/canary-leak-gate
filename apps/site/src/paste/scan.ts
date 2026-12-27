import {
  evaluate,
  reportFindings,
  reportRequest,
  scan,
  type FindingsJson,
  type Policy,
} from '@canary-leak-gate/core';
import { parseRequestText } from './parse';

export type PasteRun = Pick<FindingsJson, 'canaries' | 'requests' | 'strings' | 'findings'>;
export type Scanned =
  | { ok: false; error: string }
  /** `allowed` counts the planted values found that the policy lets this host receive. */
  | { ok: true; host: string; allowed: number; run: PasteRun };

/** The detector and the policy on pasted text, all in this page: nothing is sent or stored. */
export function scanPasted(
  text: string,
  canaries: FindingsJson['canaries'],
  policy: Policy,
): Scanned {
  const parsed = parseRequestText(text);
  if (!parsed.ok) return parsed;
  const { req } = parsed;
  try {
    const found = scan(req, canaries);
    const violations = evaluate(policy, req, found);
    return {
      ok: true,
      host: req.host,
      allowed: found.length - violations.length,
      run: { canaries, requests: [reportRequest(req)], ...reportFindings(violations) },
    };
  } catch (error) {
    return { ok: false, error: `This request could not be scanned: ${(error as Error).message}` };
  }
}
