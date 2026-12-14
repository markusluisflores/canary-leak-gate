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
