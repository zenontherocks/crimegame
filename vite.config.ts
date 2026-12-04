import { defineConfig } from 'vitest/config';

// Relative base so the same dist/ works at a domain root or under a sub-path
// such as https://<user>.github.io/crimegame/.
export default defineConfig({
  base: './',
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'preact' },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
