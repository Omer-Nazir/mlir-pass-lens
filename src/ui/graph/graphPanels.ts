import * as vscode from 'vscode';
import type { Navigation } from '../nav/navigation';
import type { NavView } from '../nav/navView';
import { GraphPanel } from './graphPanel';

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
      new GraphPanel(view, this.navigation, this.extensionUri, () => this.panels.delete(view)),
    );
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
