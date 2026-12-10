import { join } from 'node:path';
import { runTests } from '@vscode/test-electron';

/**
 * Runs the integration suite in a VS Code test host. ELECTRON_RUN_AS_NODE,
 * inherited when this runs from a VS Code terminal, would make the host start
 * as plain Node, so it is removed.
 */
async function main(): Promise<void> {
  delete process.env['ELECTRON_RUN_AS_NODE'];
  const root = join(__dirname, '../../..');
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(__dirname, 'suite.js'),
    launchArgs: ['--disable-extensions', '--disable-gpu'],
  });
}

main().catch((error: unknown) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
