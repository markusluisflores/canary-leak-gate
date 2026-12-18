import type { OutboundRequest } from './interpret';

/** `OutboundRequest` as JSON: a body is text, or base64 when it is bytes. */
export type Wire = Omit<OutboundRequest, 'body'> & {
  bodyText?: string;
  bodyBase64?: string;
};

export function toWire(r: OutboundRequest): Wire {
  const { body, ...rest } = r;
  if (body === undefined) return rest;
  return typeof body === 'string'
    ? { ...rest, bodyText: body }
    : { ...rest, bodyBase64: Buffer.from(body).toString('base64') };
}
