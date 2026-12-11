import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
};

const contexts = await Promise.all([
  esbuild.context({
    ...common,
    entryPoints: ['src/extension.ts'],
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    outfile: 'dist/extension.js',
    external: ['vscode'],
  }),
  // The graph webview: a browser page, loaded only when a graph opens.
  esbuild.context({
    ...common,
    entryPoints: ['src/webview/graph.ts'],
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    outfile: 'dist/graph.js',
    banner: {
      js: '/*! Includes elkjs (Eclipse Layout Kernel), EPL-2.0: https://github.com/kieler/elkjs */',
    },
  }),
]);

if (watch) {
  await Promise.all(contexts.map((ctx) => ctx.watch()));
} else {
  await Promise.all(contexts.map((ctx) => ctx.rebuild()));
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
}
