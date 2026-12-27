// The production build, with its CSP, served as Pages serves it. `nocsp` builds the test-only
// variant without the CSP meta.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

export async function serveSite(
  mode: 'production' | 'nocsp' = 'production',
): Promise<{ url: string; close(): Promise<void> }> {
  const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), 'site-'));
  await build({ configFile, mode, logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
    preview: { port: 0 },
  });
  return {
    url: server.resolvedUrls!.local[0]!,
    async close() {
      await server.close();
      await rm(outDir, { recursive: true, force: true });
    },
  };
}
