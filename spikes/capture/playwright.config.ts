import { defineConfig, devices } from '@playwright/test';

// The capture spike is run by hand, never in CI:
//   npx playwright test --config spikes/capture/playwright.config.ts
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../test-results/capture',
  workers: 1,
  timeout: 1_500_000,
  projects: [
    // The default headless shell, which is what the gate and CI run.
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The full Chromium build in its new headless mode, to see whether the answers differ.
    { name: 'chromium-full', use: { ...devices['Desktop Chrome'], channel: 'chromium' } },
    // Only for the "Firefox postData()" column; Chromium stays the only gate browser.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
