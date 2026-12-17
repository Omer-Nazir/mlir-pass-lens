import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts', 'test/webview/**/*.test.ts'],
    // The graph page's drawing needs a DOM.
    environmentMatchGlobs: [['test/webview/**', 'jsdom']],
  },
});
