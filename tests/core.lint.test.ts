import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

const ruleIds = async (code: string, filePath: string) => {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.map((m) => m.ruleId);
};

// packages/core must run in a browser; tsconfig's Node types would let these through.
describe('isomorphic lint rule for packages/core', () => {
  it.each([
    "export const a = Buffer.from('x');",
    'export const a = process.env;',
    "export const a = globalThis.Buffer.from('x');",
    "import { createHash } from 'node:crypto';\nexport const a = createHash;",
    "import { readFileSync } from 'fs';\nexport const a = readFileSync;",
    "export const a = () => import('node:fs');",
    "export const a = () => import('fs');",
    "export const a = () => import('crypto');",
    "export const a = () => import('fs/promises');",
    "export const a = global.Buffer.from('x');",
    'export const a = global.process;',
    "export const a = globalThis['Buffer'];",
    "export const a = globalThis['process'];",
    'export const a = () => setImmediate(() => 1);',
  ])(
    'rejects %s',
    async (code) => {
      const ids = await ruleIds(code, 'packages/core/src/probe.ts');
      expect(ids.some((id) => id?.startsWith('no-restricted-'))).toBe(true);
    },
    30_000,
  );

  it.each([
    "export const a = () => import('@noble/hashes/sha2.js');",
    "export const a = () => import('./tokens');",
    "export const a = () => import('../src/url');",
  ])(
    'allows %s',
    async (code) => {
      expect(await ruleIds(code, 'packages/core/src/probe.ts')).toEqual([]);
    },
    30_000,
  );

  it('leaves Node code outside the core alone', async () => {
    const ids = await ruleIds("export const a = Buffer.from('x');", 'scripts/probe.ts');
    expect(ids).toEqual([]);
  }, 30_000);
});
