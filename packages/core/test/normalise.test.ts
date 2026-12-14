import { describe, expect, it } from 'vitest';
import { FORM_NAMES, normaliseForms } from '../src/normalise';
import type { DataType } from '../src/types';

const forms = (type: DataType, value: string): Record<string, string> =>
  Object.fromEntries(normaliseForms({ type, value }).map((f) => [f.form, f.text]));

const texts = (type: DataType, value: string): string[] =>
  normaliseForms({ type, value }).map((f) => f.text);

describe('email forms', () => {
  it('keeps the typed value and yields trimmed, lowercased and local-part forms', () => {
    expect(texts('email', ' Canary.X7Q2@Example.Test ')).toEqual([
      ' Canary.X7Q2@Example.Test ',
      'Canary.X7Q2@Example.Test',
      'canary.x7q2@example.test',
      'canary.x7q2',
    ]);
  });

  // Unit-test only: no Gmail canary is planted in a flow (seed Q10).
  it.each(['john.doe+x@gmail.com', 'John.Doe+x@GoogleMail.com'])(
    'removes dots and the +tag for Gmail (%s)',
    (value) => {
      const domain = value.split('@')[1]!.toLowerCase();
      expect(forms('email', value).gmail).toBe(`johndoe@${domain}`);
    },
  );

  it('leaves dots and +tag alone on other domains', () => {
    expect(forms('email', 'john.doe+x@example.test').gmail).toBeUndefined();
    expect(texts('email', 'john.doe+x@example.test')).not.toContain('johndoe@example.test');
  });
});

describe('phone forms', () => {
  it("gives Meta's country-code form for its own example", () => {
    expect(texts('phone', '(650)555-1212')).toContain('16505551212');
  });

  it('yields every listed shape of the typed number', () => {
    expect(texts('phone', '(403) 555-0142')).toEqual([
      '(403) 555-0142',
      '4035550142',
      '14035550142',
      '+14035550142',
      '403-555-0142',
      '403.555.0142',
      '403 555 0142',
    ]);
  });

  it('does not double the country code when it was typed', () => {
    expect(forms('phone', '+1 403 555 0142')['country-code']).toBe('14035550142');
  });

  it('does not invent shapes for a number that is not North American', () => {
    expect(texts('phone', '555-01')).toEqual(['555-01', '55501']);
  });
});

describe('sin forms', () => {
  it('yields spaced, dashed and bare forms', () => {
    expect(texts('sin', '046 454 286')).toEqual(['046 454 286', '046-454-286', '046454286']);
  });
});

describe('postal forms', () => {
  it("yields uppercase spaced, compact and Meta's zp form", () => {
    expect(texts('postal', 'T2P 1J9')).toEqual(['T2P 1J9', 'T2P1J9', 't2p1j9']);
  });

  it('accepts a code typed in lowercase with a dash', () => {
    expect(forms('postal', 't2p-1j9')['upper-spaced']).toBe('T2P 1J9');
  });
});

describe('name forms', () => {
  it('yields first, last, full and firstlast, lowercased', () => {
    const out = texts('name', 'Quorvalen Tessbrook');
    expect(out).toEqual(
      expect.arrayContaining([
        'quorvalen',
        'tessbrook',
        'quorvalen tessbrook',
        'quorvalentessbrook',
      ]),
    );
  });

  // Catalogue entries send the name as typed (plain, base64 and form-encoded).
  it('also yields each part in typed case', () => {
    expect(texts('name', 'Quorvalen Tessbrook')).toEqual(
      expect.arrayContaining([
        'Quorvalen',
        'Tessbrook',
        'Quorvalen Tessbrook',
        'QuorvalenTessbrook',
      ]),
    );
  });

  it("strips punctuation for Meta's fn/ln rule", () => {
    const out = forms('name', "Siobh-an O'Brienson");
    expect(out['first-no-punct']).toBe('siobhan');
    expect(out['last-no-punct']).toBe('obrienson');
  });
});

describe('untidy input', () => {
  it('handles non-ASCII names with surrounding and repeated whitespace', () => {
    const out = forms('name', '  Zoë   ÉLODIE-Ångström\t');
    expect(out['full-lowercase']).toBe('zoë élodie-ångström');
    expect(out['full-no-punct']).toBe('zoë élodieångström');
    expect(out['joined-lowercase']).toBe('zoëélodie-ångström');
  });

  it('keeps combining accents when removing punctuation', () => {
    // 'e' followed by U+0301, the decomposed spelling of an accented e.
    const out = forms('name', 'Zoe\u0301-Anne Tessbrook');
    expect(out['first-no-punct']).toBe('zoe\u0301anne');
  });

  it.each<[DataType, string, string]>([
    ['email', '  john@example.test ', 'john@example.test'],
    ['phone', '  (403) 555-0142 ', '(403) 555-0142'],
    ['sin', ' 046 454 286 ', '046 454 286'],
    ['postal', ' T2P 1J9 ', 'T2P 1J9'],
  ])('keeps the trimmed typed value for %s', (type, value, trimmed) => {
    expect(texts(type, value)).toContain(trimmed);
  });

  it.each<DataType>(['email', 'phone', 'sin', 'postal', 'name'])(
    'never returns an empty, blank or duplicate form for %s',
    (type) => {
      for (const value of ['', '   ', '@', '+-()', 'x']) {
        const out = texts(type, value);
        expect(out.filter((t) => t.trim() === '')).toEqual([]);
        expect(new Set(out).size).toBe(out.length);
      }
    },
  );
});

describe('the listed set of forms', () => {
  // A form whose text equals an earlier one is dropped, so some types need more than one
  // sample for every label to show up.
  it.each<[DataType, string[]]>([
    ['email', [' John.Doe+x@Gmail.com ']],
    ['phone', [' (403) 555-0142 ']],
    // Typed with spaces hides `spaced`; typed bare hides `bare`.
    ['sin', [' 046 454 286 ', '046454286']],
    ['postal', [' t2p-1j9 ']],
    // The repeated space keeps `full` distinct from `trimmed`.
    ['name', [" Siobh-an   O'Brienson "]],
  ])('can return every listed %s form, and no other', (type, values) => {
    const labels = values.flatMap((value) => normaliseForms({ type, value }).map((f) => f.form));
    expect(new Set<string>(labels)).toEqual(new Set<string>(FORM_NAMES[type]));
  });

  it('keeps the punctuation in the lowercased name forms', () => {
    const out = forms('name', "D'Arcy O'Brienson");
    expect(out['first-lowercase']).toBe("d'arcy");
    expect(out['last-lowercase']).toBe("o'brienson");
  });
});
