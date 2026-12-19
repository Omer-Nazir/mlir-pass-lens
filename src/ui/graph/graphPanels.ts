import { homedir } from 'node:os';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Navigation } from '../nav/navigation';
import {
  type ExportBackground,
  parseSavedGraph,
  type ViewAction,
} from '../../core/graph/graphMessages';
import { shownHidden } from '../../core/nav/hiddenNodes';
import { setContext } from '../contextKeys';
import { errorText } from '../session';
import { type HoverPosition, hoverPosition } from '../nav/navHover';
import type { NavView } from '../nav/navView';
import { GRAPH_VIEW_TYPE, GraphPanel, type GraphPlacement } from './graphPanel';
import { MlirColors } from './mlirColors';

const COPIED_MESSAGE_MS = 3000;

/** View as Graph: at most one graph panel per navigation view, closing with it. */
export class GraphPanels implements vscode.Disposable {
  private readonly panels = new Map<NavView, GraphPanel>();
  private readonly colors = new MlirColors();
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly navigation: Navigation,
    private readonly extensionUri: vscode.Uri,
  ) {
    const command = vscode.commands.registerCommand;
    this.disposables = [
      this.colors,
      this.colors.onDidChange(() => {
        for (const panel of this.panels.values()) void panel.recolor();
      }),
      // From the editor title the view's URI comes along; from the palette, the active view.
      // On a raw dump, its navigation view opens first.
      command('mlirPassLens.viewAsGraph', async (uri?: unknown) => {
        const view = uri instanceof vscode.Uri ? navigation.documents.get(uri) : undefined;
        this.open(view ?? navigation.activeView() ?? (await navigation.openUnfocused()));
      }),
      // Right-click or a hover's Graph link: the op becomes the focus, then the graph shows.
      command('mlirPassLens.openInGraph', (from?: unknown) =>
        this.openInGraph(hoverPosition(from)),
      ),
      command('mlirPassLens.showWholeGraph', () =>
        this.activePanel()?.viewCommand('showWholeGraph'),
      ),
      command('mlirPassLens.showOnlyProducersAndConsumers', () =>
        this.activePanel()?.viewCommand('showOnlyProducersAndConsumers'),
      ),
      // From a graph's title bar, or from the navigation view.
      command('mlirPassLens.unfocus', () => this.viewCommand('unfocus')),
      command('mlirPassLens.showHiddenNodes', () => this.viewCommand('showHiddenNodes')),
      command('mlirPassLens.hideHiddenNodes', () => this.viewCommand('hideHiddenNodes')),
      // The graph's Export menu.
      command('mlirPassLens.saveGraphSvgTransparent', () => this.save('svg', 'transparent')),
      command('mlirPassLens.saveGraphSvgLight', () => this.save('svg', 'light')),
      command('mlirPassLens.saveGraphSvgDark', () => this.save('svg', 'dark')),
      command('mlirPassLens.saveGraphPngTransparent', () => this.save('png', 'transparent')),
      command('mlirPassLens.saveGraphPngLight', () => this.save('png', 'light')),
      command('mlirPassLens.saveGraphPngDark', () => this.save('png', 'dark')),
      command('mlirPassLens.copyGraphPngTransparent', () => this.copy('transparent')),
      command('mlirPassLens.copyGraphPngLight', () => this.copy('light')),
      command('mlirPassLens.copyGraphPngDark', () => this.copy('dark')),
      // Ctrl+Z / Ctrl+Y while a graph has the keyboard: its view's undo and redo.
      command('mlirPassLens.graphUndo', () => this.activePanel()?.stepHistory('undo')),
      command('mlirPassLens.graphRedo', () => this.activePanel()?.stepHistory('redo')),
      navigation.onDidUpdateView((view) => {
        this.panels.get(view)?.update();
        this.updateContext();
      }),
      navigation.onDidReplaceView(({ from, to }) => this.follow(from, to)),
      navigation.onDidSelect((view) => this.panels.get(view)?.showSelection()),
      vscode.window.tabGroups.onDidChangeTabs(() => {
        this.closeOrphans();
        this.updateContext();
      }),
      // Another group taking the keyboard changes no tab.
      vscode.window.tabGroups.onDidChangeTabGroups(() => this.updateContext()),
      vscode.window.registerWebviewPanelSerializer(GRAPH_VIEW_TYPE, {
        deserializeWebviewPanel: (panel, state) => this.restore(panel, state),
      }),
    ];
  }

  private open(view: NavView | undefined, placement: GraphPlacement = 'beside'): void {
    if (!view) return;
    const existing = this.panels.get(view);
    if (existing) {
      existing.reveal(placement === 'tab');
      return;
    }
    this.add(view, placement);
  }

  private add(view: NavView, where: GraphPlacement | vscode.WebviewPanel): void {
    const panel: GraphPanel = new GraphPanel(
      view,
      this.navigation,
      this.colors,
      this.extensionUri,
      () => this.panels.delete(panel.view),
      where,
    );
    this.panels.set(view, panel);
    // Disposed with the panel.
    panel.onDidChangeViewState(() => this.updateContext());
    this.updateContext();
  }

  /** A view action from the active graph, else from the active navigation view. */
  private viewCommand(action: ViewAction): Promise<void> | undefined {
    const panel = this.activePanel();
    if (panel) return panel.viewCommand(action);
    const view = this.navigation.activeView();
    return view && this.navigation.viewCommand(view, action);
  }

  /**
   * For the active graph's title bar: whether its view has a focus, whether it
   * has hidden nodes to show, and whether it shows them.
   */
  private updateContext(): void {
    const view = this.activePanel()?.view;
    void setContext('mlirPassLens.graphHasFocus', view?.state.focus !== undefined);
    void setContext(
      'mlirPassLens.graphHasHidden',
      view !== undefined && shownHidden(view.graph, view.state).size > 0,
    );
    void setContext('mlirPassLens.graphHiddenShown', view?.showsHidden ?? false);
  }

  /** A view took another's place: its graph goes on with the new one. */
  private follow(from: NavView, to: NavView): void {
    const panel = this.panels.get(from);
    if (!panel) return;
    this.panels.delete(from);
    this.panels.set(to, panel);
    panel.show(to);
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

  /**
   * The graph that has the keyboard, by the active tab. VS Code updates the
   * tabs before it tells a panel that it is active: going by the panel, a step
   * just after the graph took the keyboard back would take it for a step from
   * the navigation view, and leave the keyboard there.
   */
  activePanel(): GraphPanel | undefined {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const isGraph =
      tab?.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith(GRAPH_VIEW_TYPE);
    if (!isGraph) return undefined;
    const panels = [...this.panels.values()];
    // Two views of the same op in the same pass have graphs of the same title.
    const titled = panels.filter((p) => p.title === tab.label);
    // A tab just renamed may still show its old title.
    return titled.find((p) => p.active) ?? titled[0] ?? panels.find((p) => p.active);
  }

  /** Save as SVG or PNG: the active graph, as drawn, to a file the user picks. */
  private async save(format: 'svg' | 'png', background: ExportBackground): Promise<void> {
    const panel = this.activePanel();
    if (!panel) return;
    const what = `Save as ${format.toUpperCase()}`;
    try {
      // What is on screen now, before the dialog: the view may change meanwhile.
      const data = await panel.requestExport({ target: format, background });
      const target = await vscode.window.showSaveDialog({
        title: what,
        defaultUri: suggestedFile(panel.view, format),
        filters: { [`${format.toUpperCase()} image`]: [format] },
      });
      if (!target) return;
      const bytes = format === 'svg' ? new TextEncoder().encode(data) : Buffer.from(data, 'base64');
      await vscode.workspace.fs.writeFile(target, bytes);
    } catch (error) {
      void vscode.window.showErrorMessage(`${what} failed: ${errorText(error)}`);
    }
  }

  /** Copy as PNG: the active graph, as drawn, to the clipboard. */
  private async copy(background: ExportBackground): Promise<void> {
    const panel = this.activePanel();
    if (!panel) return;
    try {
      await panel.requestExport({ target: 'copy', background });
      // Nothing else shows that it worked.
      vscode.window.setStatusBarMessage('$(check) Graph copied as PNG', COPIED_MESSAGE_MS);
    } catch (error) {
      void vscode.window.showErrorMessage(`Copy as PNG failed: ${errorText(error)}`);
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

/** Where to save a view's graph: by its dump, `%3 · canonicalize.mlir` as `3-canonicalize.svg`. */
function suggestedFile(view: NavView, extension: string): vscode.Uri {
  const source = view.source.uri;
  const folder =
    source.scheme === 'file'
      ? vscode.Uri.joinPath(source, '..')
      : (vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir()));
  const name = basename(view.uri.path, '.mlir')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-|-$/g, '');
  return vscode.Uri.joinPath(folder, `${name || 'graph'}.${extension}`);
}
