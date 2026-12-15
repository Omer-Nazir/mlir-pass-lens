import { homedir } from 'node:os';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Navigation } from '../nav/navigation';
import { type ExportFormat, parseSavedGraph } from '../../core/graph/graphMessages';
import { errorText } from '../session';
import type { HoverPosition } from '../nav/navHover';
import type { NavView } from '../nav/navView';
import { GRAPH_VIEW_TYPE, GraphPanel, type GraphPlacement } from './graphPanel';

/** View as Graph: at most one graph panel per navigation view, closing with it. */
export class GraphPanels implements vscode.Disposable {
  private readonly panels = new Map<NavView, GraphPanel>();
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly navigation: Navigation,
    private readonly extensionUri: vscode.Uri,
  ) {
    this.disposables = [
      // From the editor title the view's URI comes along; from the palette, the active view.
      vscode.commands.registerCommand('mlirPassLens.viewAsGraph', (uri?: unknown) =>
        this.open(uri instanceof vscode.Uri ? navigation.documents.get(uri) : undefined),
      ),
      // Right-click or a hover's Graph link: the op becomes the focus, then the graph shows.
      vscode.commands.registerCommand('mlirPassLens.openInGraph', (from?: HoverPosition) =>
        this.openInGraph(from),
      ),
      vscode.commands.registerCommand('mlirPassLens.exportGraphSvg', () =>
        this.exportActive('svg'),
      ),
      vscode.commands.registerCommand('mlirPassLens.exportGraphPng', () =>
        this.exportActive('png'),
      ),
      // Ctrl+Z / Ctrl+Y while a graph has the keyboard: its view's undo and redo.
      vscode.commands.registerCommand('mlirPassLens.graphUndo', () =>
        this.activePanel()?.stepHistory('undo'),
      ),
      vscode.commands.registerCommand('mlirPassLens.graphRedo', () =>
        this.activePanel()?.stepHistory('redo'),
      ),
      navigation.onDidUpdateView((view) => this.panels.get(view)?.update()),
      vscode.window.tabGroups.onDidChangeTabs(() => this.closeOrphans()),
      vscode.window.registerWebviewPanelSerializer(GRAPH_VIEW_TYPE, {
        deserializeWebviewPanel: (panel, state) => this.restore(panel, state),
      }),
    ];
  }

  private open(from: NavView | undefined, placement: GraphPlacement = 'beside'): void {
    const view = from ?? this.navigation.activeView();
    if (!view) return;
    const existing = this.panels.get(view);
    if (existing) {
      existing.reveal(placement === 'tab');
      return;
    }
    this.add(view, placement);
  }

  private add(view: NavView, where: GraphPlacement | vscode.WebviewPanel): void {
    const onClosed = () => this.panels.delete(view);
    this.panels.set(
      view,
      new GraphPanel(view, this.navigation, this.extensionUri, onClosed, where),
    );
  }

  /** A graph tab from before a window reload shows: draw its view again, or close it without one. */
  private async restore(panel: vscode.WebviewPanel, state: unknown): Promise<void> {
    const saved = parseSavedGraph(state);
    const view = saved && (await this.navigation.viewFor(vscode.Uri.parse(saved.view)));
    // A view may have got a new graph before its old one's tab was looked at.
    if (view && !this.panels.has(view)) this.add(view, panel);
    else panel.dispose();
  }

  /**
   * Open in Graph: focuses the op, then shows its view's graph. A view that
   * had no focus (or a plain editor, which gets a new view) shows nothing
   * worth a companion yet, so the graph opens as a tab of its own; with a
   * focus, it opens beside the view as View as Graph does.
   */
  private async openInGraph(from?: HoverPosition): Promise<void> {
    const focused = await this.navigation.focusForGraph(from);
    if (focused) this.open(focused.view, focused.hadFocus ? 'beside' : 'tab');
  }

  private activePanel(): GraphPanel | undefined {
    return [...this.panels.values()].find((p) => p.active);
  }

  /** Export SVG or PNG: the active graph, as drawn, to a file the user picks. */
  private async exportActive(format: ExportFormat): Promise<void> {
    const panel = this.activePanel();
    if (!panel) return;
    const what = `Export ${format.toUpperCase()}`;
    // What is on screen now, before the dialog: the view may change meanwhile.
    const data = await panel.requestExport(format);
    if (data === undefined) {
      void vscode.window.showErrorMessage(`${what} failed: the graph has not been drawn.`);
      return;
    }
    const source = panel.view.source.uri;
    const folder =
      source.scheme === 'file'
        ? vscode.Uri.joinPath(source, '..')
        : (vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir()));
    // `%3 · canonicalize.mlir` becomes `3-canonicalize.svg` (or `.png`).
    const name = basename(panel.view.uri.path, '.mlir')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-|-$/g, '');
    const target = await vscode.window.showSaveDialog({
      title: what,
      defaultUri: vscode.Uri.joinPath(folder, `${name || 'graph'}.${format}`),
      filters: { [`${format.toUpperCase()} image`]: [format] },
    });
    if (!target) return;
    const bytes = format === 'svg' ? new TextEncoder().encode(data) : Buffer.from(data, 'base64');
    try {
      await vscode.workspace.fs.writeFile(target, bytes);
    } catch (error) {
      void vscode.window.showErrorMessage(`${what} failed: ${errorText(error)}`);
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
