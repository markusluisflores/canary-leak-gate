// From a run's requests and violations to the shape of the findings JSON. The fixture's reporter
// and the site's paste box share it, so both show the same thing for the same input.
import type { FindingsJson } from './findings';
import { isTruncated, partText } from './parts';
import type { Violation } from './policy';
import type { RequestRecord } from './types';

export function reportRequest(
  req: RequestRecord & { entryId?: string },
): FindingsJson['requests'][number] {
  const { id, host, method, url, headers, initiator, entryId } = req;
  const body = partText(req, 'body', '');
  return {
    id,
    host,
    method,
    url,
    headers,
    initiator,
    ...(body !== '' && { body_text: body }),
    truncated: isTruncated(req),
    ...(entryId !== undefined && { entry_id: entryId }),
  };
}

/** `to` indices follow the order of the violations, so sort them before if order matters. */
export function reportFindings(
  violations: Violation[],
): Pick<FindingsJson, 'strings' | 'findings'> {
  // One decoded string can sit on thousands of findings, so each is written once.
  const strings = new Map<string, number>();
  const stored = (text: string) => {
    let at = strings.get(text);
    if (at === undefined) strings.set(text, (at = strings.size));
    return at;
  };

  const findings = violations.map((v): FindingsJson['findings'][number] => ({
    request_id: v.requestId,
    part: v.part,
    part_key: v.partKey,
    canary_type: v.canaryType,
    transform: v.transform,
    decode_chain: v.chain.map(({ layer, from, to }) => ({ layer, from, to: stored(to) })),
    raw_start: v.rawStart,
    raw_end: v.rawEnd,
    decoded_start: v.decodedStart,
    decoded_end: v.decodedEnd,
    location: v.location,
    truncated: v.truncated,
    rule: v.rule,
    ...(v.messageIndex !== undefined && { message_index: v.messageIndex }),
    ...(v.role !== undefined && { role: v.role }),
  }));
  return { strings: [...strings.keys()], findings };
}
