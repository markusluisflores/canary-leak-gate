import type { FindingsJson } from '@canary-leak-gate/core';
import catalogue from './catalogue.json';
import green from './green.json';
import holdout from './holdout-result.json';
import red from './red.json';
import runs from './runs.json';

export type RunName = 'red' | 'green' | 'catalogue';

// Bundled at build time: the page fetches nothing (its CSP has connect-src 'none'). The JSON was
// validated against the findings schema by `npm run evidence:pull`.
export const loadRuns = (): Record<RunName, FindingsJson> => ({
  red: red as unknown as FindingsJson,
  green: green as unknown as FindingsJson,
  catalogue: catalogue as unknown as FindingsJson,
});

/** The CI run each file was downloaded from. */
export const runNumber = (name: RunName): number => runs[name].number;

/** The first and only score of the sealed hold-out. */
export const loadHoldout = () => holdout;

export const runUrl = (name: RunName): string => runs[name].url;
