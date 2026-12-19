import * as vscode from 'vscode';
import { setContext } from './contextKeys';

/** Loads not yet settled; several can run at once, and the pass list waits for all of them. */
let running = 0;

/**
 * Shows that a dump is loading until `done` settles: a bar on the pass list and
 * a spinner in place of the empty list's open buttons.
 */
export function showLoading(done: Promise<unknown>): void {
  const ended = done.catch(() => undefined);
  running++;
  void setContext('mlirPassLens.loading', true);
  void ended.then(() => {
    running--;
    if (running === 0) void setContext('mlirPassLens.loading', false);
  });
  void vscode.window.withProgress({ location: { viewId: 'mlirPassLens.passList' } }, () => ended);
}
