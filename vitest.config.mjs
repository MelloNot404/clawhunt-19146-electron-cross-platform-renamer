import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['verifier/cross_platform_rename.test.ts'],
    environment: 'node',
    testTimeout: 15000,
    hookTimeout: 15000,
    reporters: ['verbose'],
  },
});
