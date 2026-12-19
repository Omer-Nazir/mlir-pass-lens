import { basename } from 'node:path';
import * as vscode from 'vscode';
import { setContext } from './contextKeys';

/** A load that ends sooner shows no notification. */
const NOTIFY_AFTER_MS = 500;

/** Loads not yet settled; several can run at once, and the pass list waits for all of them. */
let running = 0;

/**
 * Shows that the dump at `path` is loading until `done` settles: a bar on the
 * pass list, a spinner in place of the empty list's open buttons, and, if it
 * takes long, a notification naming it, which is seen when the pass list is
 * hidden.
 */
export function showLoading(path: string, done: Promise<unknown>): void {
  const ended = done.catch(() => undefined);
  running++;
  void setContext('mlirPassLens.loading', true);
  void ended.then(() => {
    running--;
    if (running === 0) void setContext('mlirPassLens.loading', false);
  });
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
