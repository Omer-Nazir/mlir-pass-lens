import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { type ToWebview, parseFromWebview } from '../../core/graph/graphMessages';
import { graphModel } from '../../core/graph/graphModel';
import { visibleNodes } from '../../core/nav/navState';
import { nodeCode } from '../../core/nav/nodeCode';
import type { Navigation, NodeCommand } from '../nav/navigation';
import type { NavView } from '../nav/navView';
import type { CodeViewer } from './codeViewer';
import { graphHtml } from './graphHtml';

/** Laying out a few thousand nodes takes a few seconds; an export waits for that, no longer. */
const EXPORT_TIMEOUT_MS = 15_000;

/**
 * Graphs with more nodes than this are not drawn unless asked: on real dumps
 * opening one takes over a second, during which the panel does not respond.
 */
export const NODE_LIMIT = 1000;

/** The graph webview of one navigation view: it draws what the view shows. */
export class GraphPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  /** The page's script listens; until then a model would be lost. */
  private ready = false;
  /** The user chose to draw graphs over the limit in this panel. */
  private drawLarge = false;
  /** Nothing is drawn: the graph is over the limit. */
  private guarded = false;
  /** Waiting for the page's SVG. */
  private exporting: ((svg: string | undefined) => void) | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    readonly view: NavView,
    private readonly navigation: Navigation,
    private readonly code: CodeViewer,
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
          if (this.exporting) this.send({ type: 'export' });
        } else if (message?.type === 'drawAnyway') {
          this.drawLarge = true;
          this.post();
        } else if (message?.type === 'select') {
          void this.select(message.id);
        } else if (message?.type === 'toggle') {
          void this.command(message.id, { kind: 'toggle', way: message.way });
        } else if (message?.type === 'act') {
          void this.command(message.id, { kind: message.action });
        } else if (message?.type === 'levels') {
          const { way, levels } = message;
          void this.command(message.id, { kind: 'levels', way, levels });
        } else if (message?.type === 'exported') {
          this.exporting?.(message.svg);
        }
      }),
      this.panel.onDidDispose(() => {
        this.exporting?.(undefined);
        for (const d of this.disposables) d.dispose();
        void code.close(view);
        onClosed();
      }),
    );
  }

  /**
   * A node was clicked: its code shows beside the graph and the view's
   * cursor moves to it, while the graph keeps the keyboard for the next click.
   */
  async select(id: string): Promise<void> {
    const node = visibleNodes(this.view.graph, this.view.state).get(id);
    if (!node) return;
    // The column right of the graph's: which group is active is not settled yet at a click.
    const beside = (this.panel.viewColumn ?? vscode.ViewColumn.One) + 1;
    await this.code.show(this.view, nodeCode(this.view.graph, node), beside);
    await this.navigation.revealNode(this.view, id);
    if (!this.panel.active) this.panel.reveal(this.panel.viewColumn, false);
  }

  /** A node's badge or menu was used: change the view, which then redraws the graph. */
  private async command(id: string, command: NodeCommand): Promise<void> {
    await this.afterChange(() => this.navigation.nodeCommand(this.view, id, command));
  }

  /** Undo or redo in the view, from the graph. */
  stepHistory(direction: 'undo' | 'redo'): Promise<void> {
    return this.afterChange(() => this.navigation.stepHistory(this.view, direction));
  }

  /**
   * Runs a change to the view; if it changed anything, the text view's
   * folds catch up and the graph takes the keyboard back for the next click.
   */
  private async afterChange(change: () => Promise<void>): Promise<void> {
    const before = this.view.state;
    await change();
    if (this.view.state === before) return;
    await this.navigation.catchUp(this.view);
    this.panel.reveal(this.panel.viewColumn, false);
  }

  /** Whether this panel is the active editor (its title bar is the one showing). */
  get active(): boolean {
    return this.panel.active;
  }

  /** The graph as drawn, as an SVG file; undefined if nothing is drawn within a few seconds. */
  requestSvg(): Promise<string | undefined> {
    this.exporting?.(undefined);
    if (this.guarded) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      // A failed layout never answers.
      const timer = setTimeout(() => done(undefined), EXPORT_TIMEOUT_MS);
      const done = (svg: string | undefined): void => {
        clearTimeout(timer);
        this.exporting = undefined;
        resolve(svg);
      };
      this.exporting = done;
      if (this.ready) this.send({ type: 'export' });
    });
  }

  reveal(): void {
    this.panel.reveal(undefined, true);
  }

  /** The view changed: draw it again. */
  update(): void {
    if (this.ready) this.post();
  }

  /** The view as a graph, or past the limit only its size: the model itself is costly then. */
  private post(): void {
    const nodes = visibleNodes(this.view.graph, this.view.state).size;
    this.guarded = nodes > NODE_LIMIT && !this.drawLarge;
    if (this.guarded) {
      // Nothing will be drawn to export.
      this.exporting?.(undefined);
      this.send({ type: 'tooLarge', nodes, limit: NODE_LIMIT });
    } else this.send({ type: 'show', model: graphModel(this.view.graph, this.view.state) });
  }

  private send(message: ToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  dispose(): void {
    this.panel.dispose();
  }
}
