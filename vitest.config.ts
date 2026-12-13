import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    // Playwright specs (*.spec.ts) must never run under Vitest.
    exclude: ['**/*.spec.ts', '**/node_modules/**', '**/dist/**'],
  },
});
