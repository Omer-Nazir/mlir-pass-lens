import { join } from 'node:path';
import { runTests } from '@vscode/test-electron';

/**
 * Runs the integration suite in a VS Code test host. ELECTRON_RUN_AS_NODE,
 * inherited when this runs from a VS Code terminal, would make the host start
 * as plain Node, so it is removed.
 *
 * When an X display is available the host is forced onto X11. Electron
 * otherwise picks Wayland in a Wayland session and ignores DISPLAY, so under
 * xvfb-run the window would still open on the real screen instead of in Xvfb.
 */
async function main(): Promise<void> {
  delete process.env['ELECTRON_RUN_AS_NODE'];
  const root = join(__dirname, '../../..');
  const launchArgs = ['--disable-extensions', '--disable-gpu'];
  if (process.env['DISPLAY']) {
    launchArgs.push('--ozone-platform=x11');
  }
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(__dirname, 'suite.js'),
    launchArgs,
  });
}

main().catch((error: unknown) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
