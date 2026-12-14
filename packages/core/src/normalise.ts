import type { Canary, DataType } from './types';

/**
 * Every form a canary can take before it is encoded or hashed (seed 4.1). The set is fixed:
 * adding a form changes what the catalogue measures.
 */
export const FORM_NAMES = {
  email: ['typed', 'trimmed', 'trim+lowercase', 'local-part', 'gmail'],
  phone: ['typed', 'trimmed', 'digits', 'country-code', 'e164', 'dashed', 'dotted', 'spaced'],
  sin: ['typed', 'trimmed', 'spaced', 'dashed', 'bare'],
  postal: ['typed', 'trimmed', 'upper-spaced', 'upper-compact', 'lower-compact'],
  name: [
    'typed',
    'trimmed',
    'first',
    'last',
    'full',
    'joined',
    'first-lowercase',
    'last-lowercase',
    'full-lowercase',
    'joined-lowercase',
    'first-no-punct',
    'last-no-punct',
    'full-no-punct',
    'joined-no-punct',
  ],
} as const satisfies Record<DataType, readonly string[]>;

type Forms<T extends DataType> = Partial<Record<(typeof FORM_NAMES)[T][number], string>>;

function emailForms(trimmed: string): Forms<'email'> {
  const lower = trimmed.toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at < 0) return { 'trim+lowercase': lower };
  const local = lower.slice(0, at);
  const domain = lower.slice(at + 1);
  const forms: Forms<'email'> = { 'trim+lowercase': lower, 'local-part': local };
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    // Google's rule: drop the +tag and the dots before hashing a Gmail address.
    const user = local.replace(/\+.*$/, '').replaceAll('.', '');
    if (user) forms.gmail = `${user}@${domain}`;
  }
  return forms;
}

function phoneForms(trimmed: string): Forms<'phone'> {
  const digits = trimmed.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (national.length !== 10) return { digits };
  const parts = [national.slice(0, 3), national.slice(3, 6), national.slice(6)];
  return {
    digits: national,
    'country-code': `1${national}`,
    e164: `+1${national}`,
    dashed: parts.join('-'),
    dotted: parts.join('.'),
    spaced: parts.join(' '),
  };
}

function sinForms(trimmed: string): Forms<'sin'> {
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length !== 9) return { bare: digits };
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)];
  return { spaced: parts.join(' '), dashed: parts.join('-'), bare: digits };
}

function postalForms(trimmed: string): Forms<'postal'> {
  const compact = trimmed.replace(/[\s-]/g, '').toUpperCase();
  if (compact.length !== 6) return {};
  return {
    'upper-spaced': `${compact.slice(0, 3)} ${compact.slice(3)}`,
    'upper-compact': compact,
    // Meta's zp rule is "lowercase, no spaces or dashes". Meta gives no Canadian example,
    // so applying it to a Canadian code is our inference.
    'lower-compact': compact.toLowerCase(),
  };
}

function nameForms(trimmed: string): Forms<'name'> {
  const words = trimmed.split(/\s+/);
  // Meta's fn/ln rule is "lowercase, no punctuation"; marks (\p{M}) are part of a letter.
  const bare = words
    .map((w) => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ''))
    .filter(Boolean);
  const parts = (w: string[]) => ({
    first: w[0],
    last: w.length > 1 ? w.at(-1) : undefined,
    full: w.join(' '),
    joined: w.join(''),
  });
  const typed = parts(words);
  const lower = parts(words.map((w) => w.toLowerCase()));
  const noPunct = parts(bare);
  return {
    ...typed,
    'first-lowercase': lower.first,
    'last-lowercase': lower.last,
    'full-lowercase': lower.full,
    'joined-lowercase': lower.joined,
    'first-no-punct': noPunct.first,
    'last-no-punct': noPunct.last,
    'full-no-punct': noPunct.full,
    'joined-no-punct': noPunct.joined,
  };
}

const BUILDERS: { [T in DataType]: (trimmed: string) => Forms<T> } = {
  email: emailForms,
  phone: phoneForms,
  sin: sinForms,
  postal: postalForms,
  name: nameForms,
};

/**
 * The forms of one canary, in the order of FORM_NAMES. Blank forms are dropped (a blank needle
 * would match everything) and a text is listed once, under the first form that produced it.
 */
export function normaliseForms({ type, value }: Canary): { form: string; text: string }[] {
  const trimmed = value.trim();
  const built: Partial<Record<string, string>> = {
    typed: value,
    trimmed,
    ...BUILDERS[type](trimmed),
  };
  const seen = new Set<string>();
  return FORM_NAMES[type].flatMap((form) => {
    const text = built[form];
    if (!text?.trim() || seen.has(text)) return [];
    seen.add(text);
    return [{ form, text }];
  });
}
