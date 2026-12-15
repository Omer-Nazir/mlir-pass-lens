import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

/** A run takes about 30 s; a VS Code that never reports is stopped. */
const TIMEOUT_MS = 120_000;

/**
 * Runs reload.ts. A test host quits when its window reloads, so this starts
 * VS Code as an ordinary development window, with a second extension whose
 * activation runs the test, again after each reload. The folders are its own,
 * so it leaves the user's VS Code alone.
 */
export async function runReload(root: string, launchArgs: string[]): Promise<void> {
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
    const script = JSON.stringify(join(__dirname, 'reload.js'));
    await writeFile(
      join(driver, 'main.js'),
      `exports.activate = (context) => void require(${script}).run(context.workspaceState);\n`,
    );
    const code = spawn(
      await downloadAndUnzipVSCode(),
      [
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
      ],
      { env: { ...process.env, RELOAD_RESULT: result }, stdio: 'inherit' },
    );
    const timer = setTimeout(() => code.kill('SIGKILL'), TIMEOUT_MS);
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
