import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import type { GroupingMode } from '../../core/passes/passTree';
import { filterTerms } from '../../core/passes/passFilter';
import { errorText, type Session } from '../session';
import { registerPassListCommands } from './passListCommands';
import { DimmedEntryDecorations, PassListProvider, type PassListElement } from './passListProvider';

const MODE_LABELS: Record<GroupingMode, string> = {
  flat: 'Flat',
  scope: 'By scope',
  phase: 'By phase',
  'phase-scope': 'By phase, then scope',
};

/** The pass list tree view and its title-bar and load commands. */
export class PassListView implements vscode.Disposable {
  private readonly provider: PassListProvider;
  private readonly view: vscode.TreeView<PassListElement>;
  private readonly disposables: vscode.Disposable[] = [];
  private filterText = '';

  constructor(private readonly session: Session) {
    this.provider = new PassListProvider(session);
    this.view = vscode.window.createTreeView('mlirPassLens.passList', {
      treeDataProvider: this.provider,
      canSelectMany: true,
    });
    this.readSettings();
    this.disposables.push(
      this.view,
      session.onDidChange(() => this.update()),
      vscode.window.registerFileDecorationProvider(new DimmedEntryDecorations()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration('mlirPassLens.passListGrouping') ||
          e.affectsConfiguration('mlirPassLens.showUnchangedPasses')
        ) {
          this.readSettings();
          this.update();
        }
      }),
      ...registerPassListCommands(session, this.view),
      ...this.registerCommands(),
    );
    this.update();
  }

  get treeView(): vscode.TreeView<PassListElement> {
    return this.view;
  }

  private readSettings(): void {
    const config = vscode.workspace.getConfiguration('mlirPassLens');
    const mode = config.get<string>('passListGrouping', 'auto');
    this.provider.mode = isGroupingMode(mode) ? mode : 'auto';
    this.provider.showUnchanged = config.get<boolean>('showUnchangedPasses', false);
  }

  private update(): void {
    this.provider.refresh();
    const parts: string[] = [];
    if (this.session.phases) parts.push(`${this.session.phases.profile.name} profile`);
    if (this.filterText) parts.push(`filter: ${this.filterText}`);
    if (this.provider.hiddenCount > 0) parts.push(`${this.provider.hiddenCount} unchanged hidden`);
    this.view.description = parts.join(' · ');
    void setContext('mlirPassLens.loaded', this.session.source !== undefined);
    void setContext('mlirPassLens.filterActive', this.filterText !== '');
    void setContext('mlirPassLens.showUnchanged', this.provider.showUnchanged);
  }

  private registerCommands(): vscode.Disposable[] {
    const command = (id: string, run: (...args: never[]) => unknown): vscode.Disposable =>
      vscode.commands.registerCommand(id, run);
    return [
      command('mlirPassLens.openDumpFile', (uri?: vscode.Uri) => this.openFile(uri)),
      command('mlirPassLens.openDumpFolder', (uri?: vscode.Uri) => this.openFolder(uri)),
      command('mlirPassLens.openAsDumpFile', (uri?: vscode.Uri) =>
        this.openFile(uri ?? vscode.window.activeTextEditor?.document.uri),
      ),
      command('mlirPassLens.reload', () => this.reload()),
      command('mlirPassLens.filter', () => this.editFilter()),
      command('mlirPassLens.clearFilter', () => this.setFilter('')),
      command('mlirPassLens.groupBy', () => this.pickGrouping()),
      command('mlirPassLens.showUnchanged', () => this.setShowUnchanged(true)),
      command('mlirPassLens.hideUnchanged', () => this.setShowUnchanged(false)),
      command('mlirPassLens.collapseAll', () => this.provider.collapseAll()),
    ];
  }

  private async openFile(uri: vscode.Uri | undefined): Promise<void> {
    const target = uri ?? (await pick({ canSelectFiles: true, title: 'Open Dump File' }));
    if (!target) return;
    if (target.scheme !== 'file') {
      void vscode.window.showErrorMessage('Only files on disk can be opened as dumps.');
      return;
    }
    if (await this.session.loadFile(target.fsPath)) this.setFilter('');
  }

  private async openFolder(uri: vscode.Uri | undefined): Promise<void> {
    const target = uri ?? (await pick({ canSelectFolders: true, title: 'Open Dump Folder' }));
    if (!target) return;
    try {
      // The Explorer passes files too when the command is bound to both.
      if (!(await stat(target.fsPath)).isDirectory()) return this.openFile(target);
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read ${target.fsPath}: ${errorText(error)}`);
      return;
    }
    if (await this.session.loadFolder(target.fsPath)) this.setFilter('');
  }

  /** Re-reads the source, keeping the filter and, where it still exists, the selection. */
  private async reload(): Promise<void> {
    const selected = this.view.selection[0];
    const selectedIndex = selected?.kind === 'entry' ? selected.entry.primary.index : undefined;
    if (!(await this.session.reload()) || selectedIndex === undefined) return;
    const node = this.provider.findEntry(selectedIndex);
    if (node) await this.view.reveal(node, { select: true, focus: false });
  }

  private editFilter(): void {
    const input = vscode.window.createInputBox();
    input.title = 'Filter Passes';
    input.placeholder = 'Pass argument, class name or scope; space-separated terms all match';
    input.value = this.filterText;
    input.onDidChangeValue((value) => this.setFilter(value));
    input.onDidAccept(() => input.hide());
    input.onDidHide(() => input.dispose());
    input.show();
  }

  private setFilter(text: string): void {
    this.filterText = text.trim();
    this.provider.filter = filterTerms(this.filterText);
    this.update();
  }

  private async pickGrouping(): Promise<void> {
    const modes: GroupingMode[] = this.session.phases
      ? ['flat', 'scope', 'phase', 'phase-scope']
      : ['flat', 'scope'];
    const current = this.provider.effectiveMode();
    const choice = await vscode.window.showQuickPick(
      modes.map((mode) => ({
        label: MODE_LABELS[mode],
        description: mode === current ? 'current' : undefined,
        mode,
      })),
      { title: 'Group Passes By' },
    );
    if (!choice) return;
    await vscode.workspace
      .getConfiguration('mlirPassLens')
      .update('passListGrouping', choice.mode, vscode.ConfigurationTarget.Global);
  }

  private async setShowUnchanged(show: boolean): Promise<void> {
    await vscode.workspace
      .getConfiguration('mlirPassLens')
      .update('showUnchangedPasses', show, vscode.ConfigurationTarget.Global);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function isGroupingMode(value: string): value is GroupingMode {
  return value in MODE_LABELS;
}

async function pick(options: vscode.OpenDialogOptions): Promise<vscode.Uri | undefined> {
  const result = await vscode.window.showOpenDialog({ canSelectMany: false, ...options });
  return result?.[0];
}

function setContext(key: string, value: boolean): Thenable<unknown> {
  return vscode.commands.executeCommand('setContext', key, value);
}
