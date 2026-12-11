import { homedir } from 'node:os';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Navigation } from '../nav/navigation';
import { errorText } from '../session';
import type { NavView } from '../nav/navView';
import { CodeViewer } from './codeViewer';
import { GraphPanel } from './graphPanel';

/** View as Graph: at most one graph panel per navigation view, closing with it. */
export class GraphPanels implements vscode.Disposable {
  private readonly panels = new Map<NavView, GraphPanel>();
  private readonly code = new CodeViewer();
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly navigation: Navigation,
    private readonly extensionUri: vscode.Uri,
  ) {
    this.disposables = [
      this.code,
      // From the editor title the view's URI comes along; from the palette, the active view.
      vscode.commands.registerCommand('mlirPassLens.viewAsGraph', (uri?: unknown) =>
        this.open(uri instanceof vscode.Uri ? navigation.documents.get(uri) : undefined),
      ),
      vscode.commands.registerCommand('mlirPassLens.exportGraphSvg', () => this.exportActive()),
      // Ctrl+Z / Ctrl+Y while a graph has the keyboard: its view's undo and redo.
      vscode.commands.registerCommand('mlirPassLens.graphUndo', () =>
        this.activePanel()?.stepHistory('undo'),
      ),
      vscode.commands.registerCommand('mlirPassLens.graphRedo', () =>
        this.activePanel()?.stepHistory('redo'),
      ),
      navigation.onDidUpdateView((view) => this.panels.get(view)?.update()),
      vscode.window.tabGroups.onDidChangeTabs(() => this.closeOrphans()),
    ];
  }

  private open(from: NavView | undefined): void {
    const view = from ?? this.navigation.activeView();
    if (!view) return;
    const existing = this.panels.get(view);
    if (existing) {
      existing.reveal();
      return;
    }
    this.panels.set(
      view,
      new GraphPanel(view, this.navigation, this.code, this.extensionUri, () =>
        this.panels.delete(view),
      ),
    );
  }

  /** The view's graph, if it has one open. */
  panelOf(view: NavView): GraphPanel | undefined {
    return this.panels.get(view);
  }

  private activePanel(): GraphPanel | undefined {
    return [...this.panels.values()].find((p) => p.active);
  }

  /** Export SVG: the active graph, as drawn, to a file the user picks. */
  private async exportActive(): Promise<void> {
    const panel = this.activePanel();
    if (!panel) return;
    // What is on screen now, before the dialog: the view may change meanwhile.
    const svg = await panel.requestSvg();
    if (svg === undefined) {
      void vscode.window.showErrorMessage('Export SVG failed: the graph has not been drawn.');
      return;
    }
    const source = panel.view.source.uri;
    const folder =
      source.scheme === 'file'
        ? vscode.Uri.joinPath(source, '..')
        : (vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir()));
    // `%3 · canonicalize.mlir` becomes `3-canonicalize.svg`.
    const name = basename(panel.view.uri.path, '.mlir')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-|-$/g, '');
    const target = await vscode.window.showSaveDialog({
      title: 'Export SVG',
      defaultUri: vscode.Uri.joinPath(folder, `${name || 'graph'}.svg`),
      filters: { 'SVG image': ['svg'] },
    });
    if (!target) return;
    try {
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(svg));
    } catch (error) {
      void vscode.window.showErrorMessage(`Export SVG failed: ${errorText(error)}`);
    }
  }

  /** Closes the graph of a view no tab shows any more. Closing a graph leaves its view open. */
  private closeOrphans(): void {
    const shown = new Set(
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .flatMap((t) => (t.input instanceof vscode.TabInputText ? [t.input.uri.toString()] : [])),
    );
    for (const [view, panel] of this.panels) {
      if (!shown.has(view.uri.toString())) panel.dispose();
    }
  }

  dispose(): void {
    for (const panel of this.panels.values()) panel.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
