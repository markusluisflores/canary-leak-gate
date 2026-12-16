import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { offsetMap } from '../src/offsets';

// Bytes at the edges of what UTF-8 allows, so that invalid and cut-off sequences turn up often.
const byte = fc.constantFrom(
  ...[0x41, 0x80, 0x90, 0x9f, 0xa0, 0xbf, 0xc1, 0xc3, 0xe0, 0xe2, 0xed, 0xef],
  ...[0xf0, 0xf4, 0xff],
);

describe('offsetMap for URL text', () => {
  it('maps every decoded character to the %XX where its bytes begin', () => {
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    fc.assert(
      fc.property(fc.array(byte, { minLength: 1, maxLength: 12 }), (bytes) => {
        const source = bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
        const to = decoder.decode(new Uint8Array(bytes));
        const map = offsetMap(`ab${source}`, { layer: 'url', from: [2, 2 + source.length], to });
        for (let i = 0; i < to.length; i++) {
          // The second half of a surrogate pair has no bytes of its own.
          if (/[\udc00-\udfff]/.test(to[i]!)) continue;
          const before = bytes.slice(0, (map(i) - 2) / 3);
          expect(decoder.decode(new Uint8Array(before))).toBe(to.slice(0, i));
        }
        expect(map(to.length)).toBe(2 + source.length);
      }),
      { seed: 20261214, numRuns: 2000 },
    );
  });
});
