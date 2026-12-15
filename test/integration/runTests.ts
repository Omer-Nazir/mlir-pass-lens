import { join } from 'node:path';
import { runTests } from '@vscode/test-electron';
import { runReload } from './runReload';

/**
 * Runs the integration suite in a VS Code test host. ELECTRON_RUN_AS_NODE,
 * inherited when this runs from a VS Code terminal, would make the host start
 * as plain Node, so it is removed.
 *
 * When an X display is available the host is forced onto X11. Electron
 * otherwise picks Wayland in a Wayland session and ignores DISPLAY, so under
 * xvfb-run the window would still open on the real screen instead of in Xvfb.
 *
 * The basic password store keeps the host off the desktop keyring (GNOME
 * Keyring, KWallet). At startup VS Code asks it whether encryption is available,
 * and that call blocks the main process, which also serves file reads: when the
 * keyring didn't answer, the suite hung on the first file it opened.
 */
async function main(): Promise<void> {
  delete process.env['ELECTRON_RUN_AS_NODE'];
  const root = join(__dirname, '../../..');
  const launchArgs = ['--disable-extensions', '--disable-gpu', '--password-store=basic'];
  if (process.env['DISPLAY']) {
    launchArgs.push('--ozone-platform=x11');
  }
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(__dirname, 'suite.js'),
    launchArgs,
  });
  await runReload(root, launchArgs);
}

main().catch((error: unknown) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
