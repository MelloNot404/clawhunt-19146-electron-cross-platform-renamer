import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './verifier',
  testMatch: ['rename_ui.spec.ts'],
  timeout: 45000,
  expect: {
    timeout: 10000,
  },
  workers: 1,
  retries: 0,
  reporter: [['list']],
});
