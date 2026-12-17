import { basename } from 'node:path';
import * as vscode from 'vscode';

/** A load that ends sooner shows no notification. */
const NOTIFY_AFTER_MS = 500;

/**
 * Shows that the dump at `path` is loading until `done` settles: a bar on the
 * pass list and, if it takes long, a notification naming it, which is seen
 * when the pass list is hidden.
 */
export function showLoading(path: string, done: Promise<unknown>): void {
  const ended = done.catch(() => undefined);
  void vscode.window.withProgress({ location: { viewId: 'mlirPassLens.passList' } }, () => ended);
  const timer = setTimeout(() => {
    void vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Loading pass dumps from ${basename(path)}…`,
      },
      () => ended,
    );
  }, NOTIFY_AFTER_MS);
  void ended.then(() => clearTimeout(timer));
}
