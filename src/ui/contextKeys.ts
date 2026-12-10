import * as vscode from 'vscode';

const lastSet = new Map<string, boolean>();

/** Sets a context key, skipping the round trip when the value is unchanged (it runs per cursor move). */
export function setContext(key: string, value: boolean): Thenable<unknown> {
  if (lastSet.get(key) === value) return Promise.resolve();
  lastSet.set(key, value);
  return vscode.commands.executeCommand('setContext', key, value);
}
