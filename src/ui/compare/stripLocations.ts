import * as vscode from 'vscode';
import { setContext } from '../contextKeys';
import { updateSetting } from '../settings';

const SETTING = 'diff.stripLocations';

/**
 * The Strip Locations toggle for diffs opened by the extension (SPEC §4):
 * the setting, its title-bar commands, and the context keys that show the
 * toggle only when a side of the active diff contains locations.
 */
export class StripLocations implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  /** Fires when the setting changes. */
  readonly onDidChange = this.changed.event;
  private readonly sidesWithLocations = new Set<string>();
  private readonly disposables: vscode.Disposable[];

  constructor() {
    this.disposables = [
      this.changed,
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(`mlirPassLens.${SETTING}`)) return;
        void setContext('mlirPassLens.stripLocations', this.enabled);
        this.changed.fire();
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => this.updateContext()),
      vscode.window.onDidChangeActiveTextEditor(() => this.updateContext()),
      vscode.workspace.onDidCloseTextDocument((doc) =>
        this.sidesWithLocations.delete(doc.uri.toString()),
      ),
      vscode.commands.registerCommand('mlirPassLens.stripLocations', () =>
        updateSetting(SETTING, true),
      ),
      vscode.commands.registerCommand('mlirPassLens.keepLocations', () =>
        updateSetting(SETTING, false),
      ),
    ];
    void setContext('mlirPassLens.stripLocations', this.enabled);
  }

  get enabled(): boolean {
    return vscode.workspace.getConfiguration('mlirPassLens').get<boolean>(SETTING, true);
  }

  /** Records whether a diff side contains locations. */
  note(uri: vscode.Uri, hasLocations: boolean): void {
    if (hasLocations) this.sidesWithLocations.add(uri.toString());
    else this.sidesWithLocations.delete(uri.toString());
    this.updateContext();
  }

  private updateContext(): void {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const has =
      input instanceof vscode.TabInputTextDiff &&
      [input.original, input.modified].some((u) => this.sidesWithLocations.has(u.toString()));
    void setContext('mlirPassLens.diffHasLocations', has);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
