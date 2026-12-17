import * as vscode from 'vscode';
import { setContext } from '../contextKeys';
import { readSetting, updateSetting } from '../settings';

const SETTING = 'navigation.hideLocations';

/** The Hide / Show Locations toggle of navigation views: a setting, so every view follows it. */
export class HideLocations implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[];

  constructor(changed: () => void) {
    this.disposables = [
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(`mlirPassLens.${SETTING}`)) return;
        void setContext('mlirPassLens.locationsHidden', this.enabled);
        changed();
      }),
      vscode.commands.registerCommand('mlirPassLens.hideLocations', () =>
        updateSetting(SETTING, true),
      ),
      vscode.commands.registerCommand('mlirPassLens.showLocations', () =>
        updateSetting(SETTING, false),
      ),
    ];
    void setContext('mlirPassLens.locationsHidden', this.enabled);
  }

  get enabled(): boolean {
    return readSetting(SETTING, false);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
