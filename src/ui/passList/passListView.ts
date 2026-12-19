import { stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import * as vscode from 'vscode';
import { availableModes, type GroupingMode } from '../../core/passes/passTree';
import { filterTerms } from '../../core/passes/passFilter';
import { setContext } from '../contextKeys';
import type { Navigation } from '../nav/navigation';
import type { RecentDumps } from '../recentDumps';
import { readSetting, updateSetting } from '../settings';
import { DUMP_SCHEME, isFromSource } from '../dumpDocuments';
import { errorText, exists, type OpenSource, type Session, type SourcePath } from '../session';
import { sourceFolder } from '../sourceName';
import { registerPassListCommands } from './passListCommands';
import { PassListDecorations, PassListProvider, type PassListElement } from './passListProvider';

const MODE_LABELS: Record<GroupingMode, string> = {
  flat: 'Flat',
  scope: 'By scope, in run order',
  phase: 'By phase',
  'phase-scope': 'By phase, then scope',
};

/** The pass list tree view and its title-bar and load commands. */
export class PassListView implements vscode.Disposable {
  private readonly provider: PassListProvider;
  private readonly view: vscode.TreeView<PassListElement>;
  private readonly disposables: vscode.Disposable[] = [];
  private filterText = '';

  constructor(
    private readonly session: Session,
    private readonly extensionUri: vscode.Uri,
    private readonly recent: RecentDumps,
    private readonly navigation: Navigation,
  ) {
    this.provider = new PassListProvider(session);
    this.view = vscode.window.createTreeView('mlirPassLens.passList', {
      treeDataProvider: this.provider,
      canSelectMany: true,
    });
    this.readSettings();
    this.disposables.push(
      this.view,
      this.view.onDidExpandElement(({ element }) => this.provider.expanded(element, true)),
      this.view.onDidCollapseElement(({ element }) => this.provider.expanded(element, false)),
      session.onDidChange(() => this.update()),
      vscode.window.tabGroups.onDidChangeTabs(() => updateEditorContext()),
      vscode.window.onDidChangeActiveTextEditor(() => updateEditorContext()),
      vscode.window.tabGroups.onDidChangeTabGroups(() => updateEditorContext()),
      vscode.window.registerFileDecorationProvider(new PassListDecorations()),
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
    updateEditorContext();
    session.listed = () => this.listed();
    // Whatever was open when this workspace's window last closed.
    session.restore(recent.lastOpen());
  }

  private readSettings(): void {
    const mode = readSetting('passListGrouping', 'auto');
    this.provider.mode = isGroupingMode(mode) ? mode : 'auto';
    this.provider.showUnchanged = readSetting('showUnchangedPasses', false);
  }

  private update(): void {
    this.provider.refresh();
    const { sources } = this.session;
    const parts: string[] = [];
    const profiles = new Set(sources.flatMap((s) => (s.phases ? [s.phases.profile.name] : [])));
    if (profiles.size > 0) parts.push(`${[...profiles].join(', ')} profile`);
    if (this.filterText) parts.push(`filter: ${this.filterText}`);
    if (this.provider.hiddenCount > 0) parts.push(`${this.provider.hiddenCount} unchanged hidden`);
    // The view is alone in its container, so VS Code hides its header and the description with it.
    this.view.message = parts.length > 0 ? parts.join(' · ') : undefined;
    void setContext('mlirPassLens.loaded', sources.length > 0);
    void setContext('mlirPassLens.severalLoaded', sources.length > 1);
    void setContext('mlirPassLens.filterActive', this.filterText !== '');
    void setContext('mlirPassLens.showUnchanged', this.provider.showUnchanged);
  }

  /** Settles when VS Code has taken the rows of the last change, or the list is hidden. */
  private async listed(): Promise<void> {
    if (!this.view.visible) return;
    const listeners: vscode.Disposable[] = [];
    await new Promise<void>((resolve) => {
      listeners.push(
        this.provider.onDidList(resolve),
        this.view.onDidChangeVisibility(() => resolve()),
      );
    });
    for (const listener of listeners) listener.dispose();
    // The rows' items are made right after they are asked for.
    await new Promise((resolve) => setImmediate(resolve));
  }

  private registerCommands(): vscode.Disposable[] {
    const command = (id: string, run: (...args: never[]) => unknown): vscode.Disposable =>
      vscode.commands.registerCommand(id, run);
    return [
      command('mlirPassLens.openDumpFile', (arg?: unknown) => this.openFile(uriOf(arg))),
      command('mlirPassLens.openDumpFolder', (arg?: unknown) => this.openFolder(uriOf(arg))),
      command('mlirPassLens.openAsDumpFile', (arg?: unknown) =>
        this.openFile(uriOf(arg) ?? activeFile()),
      ),
      command('mlirPassLens.reload', async (row?: PassListElement) => {
        const open = await this.pickSource('Reload', row);
        if (open) await this.reload(open);
      }),
      command('mlirPassLens.closeDump', async (row?: PassListElement) => {
        const open = await this.pickSource('Close Dump', row);
        if (open) await this.closeDump(open);
      }),
      command('mlirPassLens.filter', () => this.editFilter()),
      command('mlirPassLens.clearFilter', () => this.setFilter('')),
      command('mlirPassLens.groupBy', () => this.pickGrouping()),
      command('mlirPassLens.showUnchanged', () => this.setShowUnchanged(true)),
      command('mlirPassLens.hideUnchanged', () => this.setShowUnchanged(false)),
      command('mlirPassLens.collapseAll', () => this.provider.collapseAll()),
      command('mlirPassLens.openRecent', () => this.openRecent()),
      command('mlirPassLens.showDumpFlags', () => this.showPage('media', 'dump-flags.md')),
      command('mlirPassLens.showTutorial', () => this.showPage('docs', 'tutorial.md')),
      command('mlirPassLens.showUserGuide', () => this.showPage('docs', 'user-guide.md')),
    ];
  }

  /** Opens a Markdown page shipped with the extension in the preview. */
  private showPage(...path: string[]): Thenable<unknown> {
    return vscode.commands.executeCommand(
      'markdown.showPreview',
      vscode.Uri.joinPath(this.extensionUri, ...path),
    );
  }

  private async openFile(uri: vscode.Uri | undefined): Promise<void> {
    const target = uri ?? (await pick({ canSelectFiles: true, title: 'Open Dump File' }));
    if (!target) return;
    if (target.scheme !== 'file') {
      void vscode.window.showErrorMessage('Only files on disk can be opened as dumps.');
      return;
    }
    await this.openSource({ kind: 'file', path: target.fsPath });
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
    await this.openSource({ kind: 'folder', path: target.fsPath });
  }

  private async openSource(path: SourcePath): Promise<void> {
    const open = await this.session.open(path);
    if (!open) return;
    if (this.session.sources.length === 1) {
      this.setFilter('');
      return;
    }
    // It may be listed below all the passes of another.
    const header = this.provider.headerOf(open);
    if (header && this.view.visible)
      await this.view.reveal(header, { select: false, focus: false });
  }

  /** The source a command acts on: its row's, the only one, or the one the user picks. */
  private async pickSource(
    title: string,
    row: PassListElement | undefined,
  ): Promise<OpenSource | undefined> {
    const { sources } = this.session;
    if (sources.length <= 1) return sources[0];
    if (row) return this.provider.sourceOf(row);
    const items = sources.map((open) => ({
      label: basename(open.source.path),
      description: sourceFolder(this.session, open),
      open,
    }));
    return (await vscode.window.showQuickPick(items, { title }))?.open;
  }

  private async openRecentDump(dump: SourcePath): Promise<void> {
    const uri = vscode.Uri.file(dump.path);
    await (dump.kind === 'file' ? this.openFile(uri) : this.openFolder(uri));
  }

  /** Recent dumps, newest first; each can be removed from the list in place. */
  private async openRecent(): Promise<void> {
    const removeButton: vscode.QuickInputButton = {
      iconPath: new vscode.ThemeIcon('close'),
      tooltip: 'Remove from Recent',
    };
    const toItem = (dump: SourcePath) => ({
      label: basename(dump.path),
      description: dirname(dump.path),
      iconPath: new vscode.ThemeIcon(dump.kind === 'file' ? 'file' : 'folder'),
      buttons: [removeButton],
      dump,
    });
    if (this.recent.list().length === 0) {
      void vscode.window.showInformationMessage('No recent dumps yet.');
      return;
    }
    const pick = vscode.window.createQuickPick<ReturnType<typeof toItem>>();
    pick.title = 'Open Recent Dump';
    pick.placeholder = 'Dump file or folder';
    pick.matchOnDescription = true;
    pick.items = this.recent.list().map(toItem);
    pick.onDidTriggerItemButton(async ({ item }) => {
      await this.recent.remove(item.dump.path);
      pick.items = this.recent.list().map(toItem);
    });
    pick.onDidAccept(async () => {
      const chosen = pick.selectedItems[0];
      pick.hide();
      if (!chosen) return;
      if (!(await exists(chosen.dump.path))) {
        await this.recent.remove(chosen.dump.path);
        void vscode.window.showWarningMessage(
          `${chosen.dump.path} no longer exists; removed it from the recent list.`,
        );
        return;
      }
      await this.openRecentDump(chosen.dump);
    });
    pick.onDidHide(() => pick.dispose());
    pick.show();
  }

  /**
   * Unloads a source and closes the tabs showing its dumps, which would only
   * say it is gone, and the navigation views made from them.
   */
  private async closeDump(open: OpenSource): Promise<void> {
    // With the last one, tabs left from sources that changed before a window reload go too.
    const isLast = this.session.sources.length === 1 && !this.session.restoring;
    const isShown = (uri: vscode.Uri | undefined): boolean =>
      uri?.scheme === DUMP_SCHEME && (isLast || isFromSource(open, uri));
    const tabs = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter(({ input }) => {
        if (input instanceof vscode.TabInputText)
          return isShown(input.uri) || isShown(this.navigation.sourceOf(input.uri));
        if (input instanceof vscode.TabInputTextDiff)
          return isShown(input.original) || isShown(input.modified);
        return false;
      });
    if (tabs.length > 0) await vscode.window.tabGroups.close(tabs);
    this.session.close(open);
    if (this.session.sources.length === 0) this.setFilter('');
  }

  /** Re-reads a source, keeping the filter and, where it still exists, the selection. */
  private async reload(open: OpenSource): Promise<void> {
    const [selected] = this.view.selection;
    const selectedIndex =
      selected?.kind === 'entry' && this.provider.sourceOf(selected) === open
        ? selected.entry.primary.index
        : undefined;
    const reloaded = await this.session.reload(open);
    if (!reloaded || selectedIndex === undefined) return;
    const node = this.provider.findEntry(reloaded, selectedIndex);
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
    const modes = availableModes(this.provider.hasPhases());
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
    await updateSetting('passListGrouping', choice.mode);
  }

  private async setShowUnchanged(show: boolean): Promise<void> {
    await updateSetting('showUnchangedPasses', show);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/**
 * The file in the active editor tab. Read from the tab, not the text editor:
 * VS Code gives extensions no text editor for very large files (over 50 MB),
 * which is what big dumps are.
 */
function activeFile(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputText ? input.uri : undefined;
}

/** Whether the active tab holds an MLIR file on disk, which the empty pass list offers to open. */
function updateEditorContext(): void {
  const uri = activeFile();
  const doc = vscode.window.activeTextEditor?.document;
  const isMlirFile =
    uri?.scheme === 'file' &&
    (uri.path.endsWith('.mlir') ||
      (doc?.uri.toString() === uri.toString() && doc.languageId === 'mlir'));
  void setContext('mlirPassLens.editorIsMlirFile', isMlirFile);
}

function isGroupingMode(value: string): value is GroupingMode {
  return value in MODE_LABELS;
}

/**
 * The Explorer passes the clicked resource; a pass list title-bar button
 * passes the focused tree item, which is not a location to open.
 */
function uriOf(arg: unknown): vscode.Uri | undefined {
  return arg instanceof vscode.Uri ? arg : undefined;
}

async function pick(options: vscode.OpenDialogOptions): Promise<vscode.Uri | undefined> {
  const result = await vscode.window.showOpenDialog({ canSelectMany: false, ...options });
  return result?.[0];
}
