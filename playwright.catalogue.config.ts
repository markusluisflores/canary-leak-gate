// The catalogue run alone (`npm run catalogue`). It is not part of the required `e2e` check.
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig(base, {
  testMatch: ['packages/fixture/test/catalogue.spec.ts'],
  testIgnore: ['**/node_modules/**'],
});
