import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      {
        extends: true,
        // The graph page's drawing needs a DOM.
        test: { name: 'webview', include: ['test/webview/**/*.test.ts'], environment: 'jsdom' },
      },
    ],
  },
});
