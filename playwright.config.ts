import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: ['packages/**/*.spec.ts', 'apps/**/*.spec.ts'],
  testIgnore: [
    '**/node_modules/**',
    '**/dist/**',
    // The slow catalogue run has its own config and workflow (playwright.catalogue.config.ts).
    '**/catalogue.spec.ts',
  ],
  forbidOnly: !!process.env.CI,
  // Chromium is the only gate browser (design decision).
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
