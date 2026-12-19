import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

/** A run takes about 15 s; a VS Code that never reports is stopped. */
const TIMEOUT_MS = 120_000;

/** Whether xvfb-run is installed, as the integration script uses it when it is. */
export function hasXvfb(): boolean {
  return (process.env['PATH'] ?? '')
    .split(delimiter)
    .some((dir) => existsSync(join(dir, 'xvfb-run')));
}

/**
 * Runs reload.ts. A test host quits when its window reloads, so this starts
 * VS Code as an ordinary development window, with a second extension whose
 * activation runs the test, again after each reload. The folders are its own,
 * so it leaves the user's VS Code alone. It gets a display of its own when it
 * can: with two windows on one display the other's focus breaks fold commands.
 */
export async function runReload(
  root: string,
  vscodeExecutablePath: string,
  launchArgs: string[],
): Promise<void> {
  const temp = await mkdtemp(join(tmpdir(), 'mlir-pass-lens-reload-'));
  const driver = join(temp, 'driver');
  const workspace = join(temp, 'workspace');
  const result = join(temp, 'result');
  try {
    await mkdir(driver);
    await mkdir(workspace);
    await writeFile(
      join(driver, 'package.json'),
      JSON.stringify({
        name: 'reload-driver',
        publisher: 'mlir-pass-lens',
        version: '0.0.0',
        engines: { vscode: '^1.90.0' },
        main: './main.js',
        activationEvents: ['onStartupFinished'],
      }),
    );
    // The test's path goes in as data, so no path, however odd, can change the
    // driver's code.
    await writeFile(join(driver, 'script.json'), JSON.stringify(join(__dirname, 'reload.js')));
    await writeFile(
      join(driver, 'main.js'),
      "exports.activate = (context) => void require(require('./script.json')).run(context.workspaceState);\n",
    );
    const args = [
      workspace,
      `--extensionDevelopmentPath=${root}`,
      `--extensionDevelopmentPath=${driver}`,
      `--user-data-dir=${join(temp, 'user')}`,
      `--shared-data-dir=${join(temp, 'shared')}`,
      `--extensions-dir=${join(temp, 'extensions')}`,
      '--no-sandbox',
      '--disable-updates',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      ...launchArgs,
    ];
    const ownDisplay = hasXvfb();
    // Its own process group, so a timeout stops VS Code and not only xvfb-run.
    const code = spawn(
      ownDisplay ? 'xvfb-run' : vscodeExecutablePath,
      ownDisplay
        ? ['-a', '--server-args=-screen 0 1280x1024x24', vscodeExecutablePath, ...args]
        : args,
      { env: { ...process.env, RELOAD_RESULT: result }, stdio: 'inherit', detached: true },
    );
    const timer = setTimeout(() => process.kill(-code.pid!, 'SIGKILL'), TIMEOUT_MS);
    await new Promise((resolve, reject) => {
      code.on('exit', resolve);
      code.on('error', reject);
    });
    clearTimeout(timer);
    const report = await readFile(result, 'utf8').catch(() => 'VS Code ended without a result');
    if (report !== 'ok') throw new Error(`Reload test: ${report}`);
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
