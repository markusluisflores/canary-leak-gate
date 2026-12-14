import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildNeedles } from '../src/needles';
import type { Canary, Needle } from '../src/types';

const email: Canary = { type: 'email', value: ' Canary.X7Q2@Example.Test ' };
const normalised = 'canary.x7q2@example.test';

const digest = (algorithm: string, text: string) => createHash(algorithm).update(text, 'utf8');

const find = (needles: Needle[], text: string) => needles.find((n) => n.text === text);

describe('plain and hex needles', () => {
  const needles = buildNeedles([email]);

  it('matches email forms without regard to case', () => {
    expect(find(needles, normalised)).toMatchObject({
      canaryType: 'email',
      form: 'trim+lowercase',
      encoding: 'plain',
      render: 'text',
      ignoreCase: true,
    });
  });

  it('adds the hex of the UTF-8 bytes once, to be matched in either case', () => {
    const hex = Buffer.from(normalised, 'utf8').toString('hex');
    expect(find(needles, hex)).toMatchObject({ encoding: 'hex', render: 'hex', ignoreCase: true });
    expect(find(needles, hex.toUpperCase())).toBeUndefined();
  });

  it('keeps names case-sensitive and postal codes case-insensitive', () => {
    const name = buildNeedles([{ type: 'name', value: 'Quorvalen Tessbrook' }]);
    expect(find(name, 'Quorvalen Tessbrook')?.ignoreCase).toBe(false);
    const postal = buildNeedles([{ type: 'postal', value: 'T2P 1J9' }]);
    expect(find(postal, 't2p1j9')?.ignoreCase).toBe(true);
  });
});

describe('hash needles', () => {
  const needles = buildNeedles([email]);

  it('includes the SHA-256 of the trimmed lowercase email as hex', () => {
    expect(find(needles, digest('sha256', normalised).digest('hex'))).toMatchObject({
      canaryType: 'email',
      form: 'trim+lowercase',
      encoding: 'sha256',
      render: 'hex',
      ignoreCase: true,
    });
  });

  it.each(['md5', 'sha1', 'sha256', 'sha512'] as const)('renders %s six ways', (algorithm) => {
    const bytes = digest(algorithm, normalised).digest();
    const base64url = bytes.toString('base64url');
    const renderings = {
      hex: bytes.toString('hex'),
      'hex-upper': bytes.toString('hex').toUpperCase(),
      base64: bytes.toString('base64'),
      'base64-unpadded': bytes.toString('base64').replace(/=+$/, ''),
      base64url,
      'base64url-padded': base64url + '='.repeat((4 - (base64url.length % 4)) % 4),
    };
    for (const text of Object.values(renderings)) {
      expect(find(needles, text), text).toMatchObject({ encoding: algorithm });
    }
  });

  it('matches base64 digests case-sensitively', () => {
    const base64 = digest('sha256', normalised).digest('base64');
    expect(find(needles, base64)?.ignoreCase).toBe(false);
  });

  it('hashes non-ASCII text as UTF-8', () => {
    const name = buildNeedles([{ type: 'name', value: 'Zoëllyn Brännström' }]);
    expect(find(name, digest('sha256', 'zoëllyn').digest('hex'))).toBeDefined();
  });
});

describe('needle set', () => {
  const canaries: Canary[] = [
    email,
    { type: 'phone', value: '(403) 555-0142' },
    { type: 'sin', value: '046 454 286' },
    { type: 'postal', value: 'T2P 1J9' },
    { type: 'name', value: 'Quorvalen Tessbrook' },
  ];

  it('is deterministic and has no duplicate texts, even for a canary listed twice', () => {
    const first = buildNeedles(canaries);
    expect(buildNeedles(canaries)).toEqual(first);
    expect(new Set(first.map((n) => n.text)).size).toBe(first.length);
    expect(buildNeedles([...canaries, ...canaries])).toEqual(first);
  });

  // Seed 4.3: a form this short matches by chance, and so would its hashes.
  it('drops forms under six characters along with their hex and hashes', () => {
    const needles = buildNeedles([{ type: 'name', value: 'Ada Tessbrook' }]);
    expect(find(needles, 'Ada')).toBeUndefined();
    expect(find(needles, digest('sha256', 'ada').digest('hex'))).toBeUndefined();
    expect(find(needles, 'Tessbrook')).toBeDefined();
  });

  it('drops a five-character form along with its hex and hash', () => {
    const needles = buildNeedles([{ type: 'name', value: 'Quinn Tessbrook' }]);
    expect(find(needles, 'Quinn')).toBeUndefined();
    expect(find(needles, Buffer.from('Quinn').toString('hex'))).toBeUndefined();
    expect(find(needles, digest('sha256', 'Quinn').digest('hex'))).toBeUndefined();
  });

  it('keeps a form of exactly six characters', () => {
    expect(find(buildNeedles([{ type: 'postal', value: 'T2P 1J9' }]), 'T2P1J9')).toBeDefined();
  });

  it('says which boundary each needle must sit on', () => {
    const needles = buildNeedles(canaries);
    expect(find(needles, 'T2P 1J9')?.boundary).toBe('alnum');
    expect(find(needles, '046454286')?.boundary).toBe('alnum');
    expect(find(needles, '14035550142')?.boundary).toBe('digit');
    // Exactly ten characters: long enough to need only the digit rule.
    expect(find(needles, '4035550142')?.boundary).toBe('digit');
    expect(find(needles, '403-555-0142')?.boundary).toBe('digit');
    expect(find(needles, normalised)?.boundary).toBe('none');
    expect(find(needles, Buffer.from('4035550142').toString('hex'))?.boundary).toBe('none');
  });
});
