import { join } from 'node:path';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';
import { hasXvfb, runReload } from './runReload';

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
 *
 * The suite and the reload test run at the same time. They don't share a
 * profile: the suite uses the default user data and extensions folders under
 * .vscode-test, the reload test its own temporary ones, and VS Code's
 * single-instance lock is per user data folder. VS Code is downloaded once
 * here, so the two never unpack it at the same time. The reload test gets its
 * own X display (see runReload.ts).
 */
async function main(): Promise<void> {
  delete process.env['ELECTRON_RUN_AS_NODE'];
  const root = join(__dirname, '../../..');
  const launchArgs = ['--disable-extensions', '--disable-gpu', '--password-store=basic'];
  if (process.env['DISPLAY']) {
    launchArgs.push('--ozone-platform=x11');
  }
  const vscodeExecutablePath = await downloadAndUnzipVSCode();
  const suite = () =>
    runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath: root,
      extensionTestsPath: join(__dirname, 'suite.js'),
      launchArgs,
    });
  // Without xvfb-run both would share the one screen, and the focus moving
  // between the two windows breaks the suite's fold commands: one after the other.
  // Both always run to the end, so one failing doesn't leave the other's window open.
  const results = hasXvfb()
    ? await Promise.allSettled([suite(), runReload(root, vscodeExecutablePath, launchArgs)])
    : [
        ...(await Promise.allSettled([suite()])),
        ...(await Promise.allSettled([runReload(root, vscodeExecutablePath, launchArgs)])),
      ];
  const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (failures.length > 0) throw new AggregateError(failures, 'Some integration tests failed');
}

main().catch((error: unknown) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
