import * as vscode from 'vscode';
import { stripLocationsEnabled } from '../dumpDocuments';

/**
 * Tracks which diff sides contain locations, so the Strip Locations toggle
 * shows only on those diffs (SPEC §4), and keeps its context keys current.
 */
class DiffLocations {
  private readonly withLocations = new Set<string>();

  record(left: vscode.Uri, right: vscode.Uri, has: boolean): void {
    for (const uri of [left, right]) {
      if (has) this.withLocations.add(uri.toString());
      else this.withLocations.delete(uri.toString());
    }
    this.updateContext();
  }

  updateContext(): void {
    const uri = vscode.window.activeTextEditor?.document.uri.toString();
    const active = uri !== undefined && this.withLocations.has(uri);
    void vscode.commands.executeCommand('setContext', 'mlirPassLens.diffHasLocations', active);
    void vscode.commands.executeCommand(
      'setContext',
      'mlirPassLens.stripLocations',
      stripLocationsEnabled(),
    );
  }
}

export const diffLocations = new DiffLocations();

export function registerStripLocations(): vscode.Disposable[] {
  const setStrip = (strip: boolean) => () =>
    vscode.workspace
      .getConfiguration('mlirPassLens')
      .update('diff.stripLocations', strip, vscode.ConfigurationTarget.Global);
  return [
    vscode.commands.registerCommand('mlirPassLens.stripLocations', setStrip(true)),
    vscode.commands.registerCommand('mlirPassLens.keepLocations', setStrip(false)),
    vscode.window.onDidChangeActiveTextEditor(() => diffLocations.updateContext()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mlirPassLens.diff.stripLocations')) diffLocations.updateContext();
    }),
  ];
}
