import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { type ToWebview, parseFromWebview } from '../../core/graph/graphMessages';
import { graphModel } from '../../core/graph/graphModel';
import type { Navigation } from '../nav/navigation';
import type { NavView } from '../nav/navView';
import { graphHtml } from './graphHtml';

/** The graph webview of one navigation view: it draws what the view shows. */
export class GraphPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  /** The page's script listens; until then a model would be lost. */
  private ready = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    readonly view: NavView,
    navigation: Navigation,
    extensionUri: vscode.Uri,
    onClosed: () => void,
  ) {
    const dist = vscode.Uri.joinPath(extensionUri, 'dist');
    this.panel = vscode.window.createWebviewPanel(
      'mlirPassLens.graph',
      // The view's own tab label.
      `Graph · ${basename(view.uri.path)}`,
      // Beside the view, which keeps the keyboard: the graph is a companion to it.
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [dist] },
    );
    const webview = this.panel.webview;
    webview.html = graphHtml({
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'graph.js')).toString(),
    });
    this.disposables.push(
      // A hidden panel's page is unloaded; shown again, it says ready again and gets the model.
      webview.onDidReceiveMessage((data: unknown) => {
        const message = parseFromWebview(data);
        if (message?.type === 'ready') {
          this.ready = true;
          this.post();
        } else if (message?.type === 'select') {
          void navigation.revealNode(view, message.id);
        }
      }),
      this.panel.onDidDispose(() => {
        for (const d of this.disposables) d.dispose();
        onClosed();
      }),
    );
  }

  reveal(): void {
    this.panel.reveal(undefined, true);
  }

  /** The view changed: draw it again. */
  update(): void {
    if (this.ready) this.post();
  }

  private post(): void {
    const message: ToWebview = {
      type: 'show',
      model: graphModel(this.view.graph, this.view.state),
    };
    void this.panel.webview.postMessage(message);
  }

  dispose(): void {
    this.panel.dispose();
  }
}
