import { describe, expect, it } from 'vitest';
import { base64Tokens, hexTokens, onBoundary, pairValues, urlSegments } from '../src/tokens';

const texts = (tokens: { text: string }[]) => tokens.map((t) => t.text);

describe('base64 tokens', () => {
  it('gives the span of a token inside other text', () => {
    expect(base64Tokens('token=aGVsbG8gd29ybGQ=&v=1')).toContainEqual({
      start: 6,
      end: 22,
      text: 'aGVsbG8gd29ybGQ=',
      alphabet: 'base64',
    });
  });

  it('finds a token glued to a path by either alphabet', () => {
    expect(texts(base64Tokens('/v1/aGVsbG8gd29ybGQ'))).toContain('aGVsbG8gd29ybGQ');
    expect(texts(base64Tokens('ab-_cdefgh'))).toContain('ab-_cdefgh');
  });

  it('ignores tokens under eight characters and lists each span once', () => {
    expect(base64Tokens('abcdefg')).toEqual([]);
    expect(base64Tokens('abcdefgh')).toHaveLength(1);
  });
});

describe('hex tokens', () => {
  it('takes even runs of at least twelve characters', () => {
    expect(texts(hexTokens('id=616263646566;x=6162636465;y=6162636465666'))).toEqual([
      '616263646566',
    ]);
  });
});

describe('url segments', () => {
  it('splits only on characters that URL encoders always escape', () => {
    expect(texts(urlSegments(`{"u":"O'Brien%40x?a=1"} a+b&c`))).toEqual([
      '{',
      'u',
      ':',
      `O'Brien%40x?a=1`,
      '}',
      'a+b',
      'c',
    ]);
  });
});

describe('pair values', () => {
  it('gives each value after the first = of a ;-separated pair, with its span', () => {
    const segment = { start: 10, end: 24, text: 'a=1;b=x=y;flag' };
    expect(pairValues(segment)).toEqual([
      { start: 12, end: 13, text: '1' },
      { start: 16, end: 19, text: 'x=y' },
    ]);
  });
});

describe('token boundaries', () => {
  it('rejects a letter or digit on either side under the alnum rule', () => {
    expect(onBoundary('zip=T2P1J9&', 4, 10, 'alnum')).toBe(true);
    expect(onBoundary('T2P1J9', 0, 6, 'alnum')).toBe(true);
    expect(onBoundary('xT2P1J9', 1, 7, 'alnum')).toBe(false);
    expect(onBoundary('T2P1J9é', 0, 6, 'alnum')).toBe(false);
  });

  it('reads a surrogate pair beside a match as one letter', () => {
    const astral = '\u{1D400}';
    expect(onBoundary(`${astral}T2P1J9`, 2, 8, 'alnum')).toBe(false);
    expect(onBoundary(`T2P1J9${astral}`, 0, 6, 'alnum')).toBe(false);
  });

  it('rejects only digits under the digit rule', () => {
    expect(onBoundary('tel14035550142x', 3, 14, 'digit')).toBe(true);
    expect(onBoundary('9140355501420', 1, 12, 'digit')).toBe(false);
  });

  it('accepts anything when there is no rule', () => {
    expect(onBoundary('xabcx', 1, 4, 'none')).toBe(true);
  });
});
