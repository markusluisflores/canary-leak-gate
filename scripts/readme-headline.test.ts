import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import runs from '../apps/site/src/data/runs.json';
import { README, resultsBlock, withResults } from './readme-headline';

const readme = readFileSync(README, 'utf8').replaceAll('\r\n', '\n');

test('the README results block equals the one built from the findings JSON', () => {
  // If this fails, run `npm run readme:headline`.
  expect(readme).toContain(resultsBlock());
  expect(withResults(readme)).toBe(readme);
});

test('the README links the published red and green runs', () => {
  for (const { url } of [runs.red, runs.green]) expect(readme).toContain(`](${url})`);
});

test('every relative link in the README points at a file', () => {
  const links = [...readme.matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((m) => m[1]!);
  expect(links.length).toBeGreaterThan(0);
  for (const link of links)
    expect(existsSync(new URL(`../${link}`, import.meta.url)), link).toBe(true);
});
