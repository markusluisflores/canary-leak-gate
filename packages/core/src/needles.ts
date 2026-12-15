import { md5, sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { normaliseForms } from './normalise';
import type { Canary, DataType, Needle, Rendering } from './types';

// Seed 4.3: anything shorter matches by chance. A form under this is dropped with its hashes.
const MIN_LENGTH = 6;
// Seed 4.3: shorter needles must sit on token boundaries.
const UNBOUNDED_LENGTH = 10;

const HASHES = { md5, sha1, sha256, sha512 };

function renderDigest(bytes: Uint8Array): [Rendering, string][] {
  const hex = bytesToHex(bytes);
  const base64 = btoa(String.fromCharCode(...bytes));
  const unpadded = base64.replace(/=+$/, '');
  const urlSafe = (s: string) => s.replaceAll('+', '-').replaceAll('/', '_');
  return [
    ['hex', hex],
    ['hex-upper', hex.toUpperCase()],
    ['base64', base64],
    ['base64-unpadded', unpadded],
    ['base64url', urlSafe(unpadded)],
    ['base64url-padded', urlSafe(base64)],
  ];
}

function needle(
  canaryType: DataType,
  form: string,
  encoding: Needle['encoding'],
  render: Rendering,
  text: string,
): Needle {
  const plain = render === 'text';
  const caseless = canaryType === 'email' || canaryType === 'postal';
  let boundary: Needle['boundary'] = 'none';
  if (plain && [...text].length < UNBOUNDED_LENGTH) boundary = 'alnum';
  else if (plain && !/\p{L}/u.test(text)) boundary = 'digit';
  return {
    canaryType,
    form,
    text,
    encoding,
    render,
    ignoreCase: render.startsWith('hex') || (plain && caseless),
    boundary,
  };
}

/**
 * Everything to search for: each form of each canary as it is, as hex, and hashed. A text is
 * listed once, under the first canary and form that produced it.
 */
export function buildNeedles(canaries: Canary[]): Needle[] {
  const utf8 = new TextEncoder();
  const all = canaries.flatMap((canary) =>
    normaliseForms(canary).flatMap(({ form, text }) => {
      if ([...text].length < MIN_LENGTH) return [];
      const bytes = utf8.encode(text);
      return [
        needle(canary.type, form, 'plain', 'text', text),
        needle(canary.type, form, 'hex', 'hex', bytesToHex(bytes)),
        ...Object.entries(HASHES).flatMap(([name, hash]) =>
          renderDigest(hash(bytes)).map(([render, rendered]) =>
            needle(canary.type, form, name as keyof typeof HASHES, render, rendered),
          ),
        ),
      ];
    }),
  );
  const seen = new Set<string>();
  return all.filter((n) => !seen.has(n.text) && seen.add(n.text));
}
