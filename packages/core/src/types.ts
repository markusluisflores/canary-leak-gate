import type { DecodeStep } from './decode';

export type DataType = 'email' | 'phone' | 'sin' | 'postal' | 'name';

/** A fake personal value planted in a flow, as the user types it. */
export type Canary = { type: DataType; value: string };

export type HashName = 'md5' | 'sha1' | 'sha256' | 'sha512';

export type Rendering =
  'text' | 'hex' | 'hex-upper' | 'base64' | 'base64-unpadded' | 'base64url' | 'base64url-padded';

/**
 * What must surround a match: `alnum` allows no letter or digit on either side, `digit` allows no
 * digit, `none` allows anything.
 */
export type Boundary = 'alnum' | 'digit' | 'none';

/** A string to search for: one rendering of one form of a canary. */
export type Needle = {
  canaryType: DataType;
  form: string;
  text: string;
  /** `plain` is the form itself, `hex` the hex of its UTF-8 bytes, otherwise the hash of them. */
  encoding: 'plain' | 'hex' | HashName;
  render: Rendering;
  ignoreCase: boolean;
  boundary: Boundary;
};

export type Part = 'path' | 'query' | 'header' | 'cookie' | 'body';

/** One outgoing request, as the fixture captured it or a reader typed it. */
export type RequestRecord = {
  id: string;
  host: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes?: Uint8Array;
  /** UTF-8 view of `bodyBytes` when that is valid UTF-8, else absent. */
  bodyText?: string;
  bodySha256?: string;
  initiator: 'fetch' | 'beacon' | 'xhr' | 'image' | 'other';
};

/** One canary leaving in one place. `scan` says how the offsets are counted. */
export type Finding = {
  requestId: string;
  part: Part;
  partKey: string;
  canaryType: DataType;
  transform: string;
  /**
   * The layers peeled off to reach the match, outermost first; empty if it was found as sent. The
   * first step's `from` is rewritten into `partText` coordinates, so it equals
   * `[rawStart, rawEnd]`. The `from` of every later step stays relative to the previous step's
   * `to`, as `decodeLayers` returns it.
   */
  chain: DecodeStep[];
  rawStart: number;
  rawEnd: number;
  decodedStart: number;
  decodedEnd: number;
  /** `scan` always sets `plain`; the policy evaluator sets `prompt`. */
  location: 'plain' | 'prompt';
  truncated: boolean;
};
