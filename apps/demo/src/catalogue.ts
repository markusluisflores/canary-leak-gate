import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateEntries, type CatalogueEntry } from '../../../scripts/validate-catalogue';

export type { CatalogueEntry };

const here = dirname(fileURLToPath(import.meta.url));

/** The repository's `catalogue/` folder. */
export const CATALOGUE_DIR = join(here, '..', '..', '..', 'catalogue');

/**
 * Every entry of the main set and the out-of-matrix set, in file order.
 * A file that fails the schema is an error: the demo never plays half a catalogue.
 */
export function loadCatalogue(dir: string = CATALOGUE_DIR): CatalogueEntry[] {
  const entries: CatalogueEntry[] = [];
  for (const sub of ['entries', 'out-of-matrix']) {
    const folder = join(dir, sub);
    if (!existsSync(folder)) continue;
    for (const file of readdirSync(folder)
      .filter((f) => f.endsWith('.yml'))
      .sort()) {
      const parsed: unknown = parse(readFileSync(join(folder, file), 'utf8'));
      const problems = validateEntries(parsed);
      if (problems.length) throw new Error(`${sub}/${file}: ${problems.join('; ')}`);
      entries.push(...(parsed as CatalogueEntry[]));
    }
  }
  return entries;
}
