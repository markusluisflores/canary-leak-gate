import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import { builtinModules } from 'node:module';
import tseslint from 'typescript-eslint';

const ISOMORPHIC = 'packages/core runs in the browser too: no Node APIs.';
// A selector's regex cannot hold a bare slash, so `fs/promises` is written with its escape.
const BUILTIN = `^(node:.*|${builtinModules.join('|').replaceAll('/', '\\u002F')})$`;

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/coverage/**',
    'playwright-report/**',
    'test-results/**',
    'docs/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      'no-console': 'warn',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // The root tsconfig loads Node's types, so only lint stops these here.
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'Buffer',
          'process',
          'global',
          'setImmediate',
          'require',
          '__dirname',
          '__filename',
        ].map((name) => ({ name, message: ISOMORPHIC })),
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: builtinModules.map((name) => ({ name, message: ISOMORPHIC })),
          patterns: [{ group: ['node:*'], message: ISOMORPHIC }],
        },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: `ImportExpression[source.value=/${BUILTIN}/]`, message: ISOMORPHIC },
        {
          selector:
            "MemberExpression[object.name='globalThis'][property.name=/^(Buffer|process)$/]",
          message: ISOMORPHIC,
        },
        {
          selector:
            "MemberExpression[object.name='globalThis'][property.value=/^(Buffer|process)$/]",
          message: ISOMORPHIC,
        },
      ],
    },
  },
);
