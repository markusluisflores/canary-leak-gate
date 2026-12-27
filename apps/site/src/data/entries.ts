// The catalogue's own files, bundled at build time.
import type { DataType } from '@canary-leak-gate/core';
import { parse } from 'yaml';
import changelog from '../../../../catalogue/CHANGELOG.md?raw';

export type Entry = {
  id: string;
  kind: 'leak' | 'control' | 'blind_spot' | 'unrealisable';
  category: string;
  dataType: DataType;
  expectedHost: string;
  via?: string;
  outOfMatrix: boolean;
};

const read = (files: Record<string, string>, outOfMatrix: boolean): Entry[] =>
  Object.values(files).flatMap((text) =>
    (parse(text) as Entry[]).map((entry) => ({ ...entry, outOfMatrix })),
  );

export const entries: Entry[] = [
  ...read(
    import.meta.glob('../../../../catalogue/entries/*.yml', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
    false,
  ),
  ...read(
    import.meta.glob('../../../../catalogue/out-of-matrix/*.yml', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
    true,
  ),
];

export { changelog };
