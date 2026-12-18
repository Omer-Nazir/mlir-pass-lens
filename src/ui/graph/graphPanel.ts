import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import {
  type CodeColors,
  type ExportRequest,
  type ToWebview,
  type ViewAction,
  parseFromWebview,
} from '../../core/graph/graphMessages';
import { graphModel } from '../../core/graph/graphModel';
import { type NodeCode, nodeCode } from '../../core/graph/nodeCode';
import { quotedNameOps } from '../../core/graph/quotedName';
import { nodeKey } from '../../core/nav/dataflow';
import { closedMembers, drawnAs } from '../../core/graph/groupShape';
import { isEmpty, visibleNodes } from '../../core/nav/navState';
import type { Selection } from '../../core/nav/selection';
import { canGroupNodes, groupCommand, groupNodes, setGroupOpen } from '../nav/groupCommands';
import type { Navigation, NodeCommand } from '../nav/navigation';
import type { NavView } from '../nav/navView';
import { readSetting } from '../settings';
import { isInsAndOuts } from '../../core/graph/operandGroups';
import { graphHtml } from './graphHtml';
import type { MlirColors } from './mlirColors';

/** Laying out a few thousand nodes takes a few seconds; an export waits for that, no longer. */
const EXPORT_TIMEOUT_MS = 15_000;
const NOT_DRAWN = 'the graph has not been drawn.';
/** VS Code reports a revealed panel active within a few hundred ms, even on a busy machine. */
const ACTIVE_WAIT_MS = 1000;
const QUOTED_NAME_OPS = 'graph.quotedNameOps';
const INS_AND_OUTS_SETTING = 'graph.insAndOuts';

/**
 * Graphs with more nodes than this are not drawn unless asked: on real dumps
 * opening one takes over a second, during which the panel does not respond.
 */
export const NODE_LIMIT = 1000;

/**
 * Where a graph opens: beside its view, which keeps the keyboard, or as a
 * tab of its own in the view's group, in front of it.
 */
export type GraphPlacement = 'beside' | 'tab';

export const GRAPH_VIEW_TYPE = 'mlirPassLens.graph';

/** The graph webview of a navigation view, and of the one that takes its place: it draws what the view shows. */
export class GraphPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  /** The page's script listens; until then a model would be lost. */
  private ready = false;
  /** The user chose to draw graphs over the limit in this panel. */
  private drawLarge = false;
  /** Nothing is drawn: the graph is over the limit. */
  private guarded = false;
  /** An export the webview is making: what was asked for, and what takes its data or the failure. */
  private exporting:
    | { request: ExportRequest; done: (data: string) => void; fail: (reason: string) => void }
    | undefined;
  /** The node code last sent to show below the graph, for new colours when the theme changes. */
  private code: NodeCode | undefined;
  /** Colouring takes a moment: a click's code is sent only if no later click came meanwhile. */
  private codeRequest = 0;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private shown: NavView,
    private readonly navigation: Navigation,
    private readonly colors: MlirColors,
    private readonly extensionUri: vscode.Uri,
    onClosed: () => void,
    /** Where to open it, or the panel VS Code kept over a window reload. */
    where: GraphPlacement | vscode.WebviewPanel = 'beside',
  ) {
    this.panel =
      typeof where === 'object'
        ? where
        : vscode.window.createWebviewPanel(
            GRAPH_VIEW_TYPE,
            titleOf(shown),
            // Beside, the graph is a companion to the view; as a tab, it is what you look at.
            where === 'beside'
              ? { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }
              : { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
          );
    const webview = this.panel.webview;
    webview.options = { enableScripts: true, localResourceRoots: [this.dist] };
    this.loadPage();
    this.disposables.push(
      // A hidden panel's page is unloaded; shown again, it says ready again and gets the model.
      webview.onDidReceiveMessage((data: unknown) => {
        const message = parseFromWebview(data);
        if (message?.type === 'ready') {
          this.ready = true;
          this.post();
          if (this.exporting) this.send({ type: 'export', ...this.exporting.request });
        } else if (message?.type === 'drawAnyway') {
          this.drawLarge = true;
          this.post();
        } else if (message?.type === 'showCode') {
          void this.showCode(message.id);
        } else if (message?.type === 'probe') {
          void this.navigation.probe(this.view, message.selection);
        } else if (message?.type === 'toggle') {
          void this.command(message.id, { kind: 'toggle', way: message.way });
        } else if (message?.type === 'act') {
          void this.command(message.id, { kind: message.action });
        } else if (message?.type === 'actOnAll') {
          const { ids, action } = message;
          void this.afterChange(() => this.navigation.nodesCommand(this.view, ids, action));
        } else if (message?.type === 'canGroup') {
          const { ids } = message;
          this.send({ type: 'canGroup', ids, ok: canGroupNodes(this.view, ids) });
        } else if (message?.type === 'group') {
          void this.afterChange(() => groupNodes(this.navigation, this.view, message.ids));
        } else if (message?.type === 'groupAct') {
          const { key, action } = message;
          void this.afterChange(() => groupCommand(this.navigation, this.view, key, action));
        } else if (message?.type === 'view') {
          void this.viewCommand(message.action);
        } else if (message?.type === 'levels') {
          const { way, levels } = message;
          void this.command(message.id, { kind: 'levels', way, levels });
        } else if (message?.type === 'setGroupOpen') {
          const { id, open } = message;
          void this.afterChange(() => setGroupOpen(this.navigation, this.view, id, open));
        } else if (message?.type === 'exported' || message?.type === 'exportFailed') {
          const asked = this.exporting?.request;
          if (asked?.target !== message.target || asked.background !== message.background) return;
          if (message.type === 'exported') this.exporting?.done(message.data);
          else this.exporting?.fail(message.reason);
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration(`mlirPassLens.${QUOTED_NAME_OPS}`) ||
          e.affectsConfiguration(`mlirPassLens.${INS_AND_OUTS_SETTING}`)
        )
          this.update();
      }),
      this.panel.onDidDispose(() => {
        this.exporting?.fail(NOT_DRAWN);
        for (const d of this.disposables) d.dispose();
        onClosed();
      }),
    );
  }

  get view(): NavView {
    return this.shown;
  }

  private get dist(): vscode.Uri {
    return vscode.Uri.joinPath(this.extensionUri, 'dist');
  }

  private loadPage(): void {
    const { webview } = this.panel;
    webview.html = graphHtml({
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(this.dist, 'graph.js')).toString(),
      view: this.shown.uri.toString(),
    });
  }

  /**
   * Goes on with another view, in the same tab. The page starts afresh: node
   * ids mean other nodes in another dump, so nothing drawn carries over.
   */
  show(view: NavView): void {
    this.exporting?.fail(NOT_DRAWN);
    this.shown = view;
    this.panel.title = titleOf(view);
    this.ready = false;
    this.code = undefined;
    this.codeRequest++;
    this.loadPage();
  }

  /**
   * A node was clicked: the navigation view goes to it if it is visible beside
   * the graph; otherwise the graph shows its code below the drawing. For a
   * closed group, that is its first op's.
   */
  private async showCode(id: string): Promise<void> {
    const request = ++this.codeRequest;
    const uri = this.view.uri.toString();
    const { graph, state } = this.view;
    const visible = visibleNodes(graph, state);
    const node = visible.get(id) ?? closedMembers(graph, state, visible, id)[0];
    if (vscode.window.visibleTextEditors.some((e) => e.document.uri.toString() === uri)) {
      this.code = undefined;
      this.send({ type: 'code', code: undefined });
      if (node) await this.navigation.revealNode(this.view, nodeKey(node));
      return;
    }
    // Under the id clicked: the panel is about what the graph draws.
    const code = node && nodeCode(graph, id, node);
    if (code && !hintsEnabled(this.view.uri)) code.hints = [];
    const colors = code && (await this.codeColors(code));
    if (request !== this.codeRequest) return;
    this.code = code;
    this.send(colors ? { type: 'code', code, colors } : { type: 'code', code });
  }

  /** The theme changed: the code below the graph, if it still shows, takes its colours. */
  async recolor(): Promise<void> {
    const { code } = this;
    const request = this.codeRequest;
    const colors = code && (await this.codeColors(code));
    if (code && colors && request === this.codeRequest)
      this.send({ type: 'recolor', id: code.id, colors });
  }

  private async codeColors(code: NodeCode): Promise<CodeColors | undefined> {
    const [text, aliases] = await Promise.all([
      this.colors.highlight(code.code),
      this.colors.highlight(code.aliases),
    ]);
    return text && aliases && { code: text, aliases };
  }

  /** A node's arrow or menu was used: change the view, which then redraws the graph. */
  private async command(id: string, command: NodeCommand): Promise<void> {
    await this.afterChange(() => this.navigation.nodeCommand(this.view, id, command));
  }

  /** Changes the view as a whole, from a menu or the graph's title bar. */
  viewCommand(action: ViewAction): Promise<void> {
    return this.afterChange(() => this.navigation.viewCommand(this.view, action));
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
    if (!(await this.navigation.catchUp(this.view))) {
      this.panel.reveal(this.panel.viewColumn, false);
      return;
    }
    // VS Code reports the graph active again a moment later. Until then a
    // graph command, such as Ctrl+Z again, finds no active graph and does nothing.
    const active = this.activeAgain();
    this.panel.reveal(this.panel.viewColumn, false);
    await active;
  }

  /** Resolves once VS Code reports the panel active, or after a second if it never does. */
  private activeAgain(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        listener.dispose();
        resolve();
      };
      const timer = setTimeout(done, ACTIVE_WAIT_MS);
      const listener = this.panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.active) done();
      });
    });
  }

  /** Whether this panel is the active editor (its title bar is the one showing). */
  get active(): boolean {
    return this.panel.active;
  }

  /**
   * The graph as drawn, as an SVG file's text or a PNG's bytes in base64; a
   * copy gives nothing, and is on the clipboard once this resolves. Rejects
   * if that fails, or nothing is drawn within a few seconds.
   */
  requestExport(request: ExportRequest): Promise<string> {
    this.exporting?.fail(NOT_DRAWN);
    if (this.guarded) return Promise.reject(new Error(NOT_DRAWN));
    // Only a page with the keyboard may write to the clipboard.
    if (request.target === 'copy') this.panel.reveal(this.panel.viewColumn, false);
    return new Promise((resolve, reject) => {
      const settle = (): void => {
        clearTimeout(timer);
        this.exporting = undefined;
      };
      const done = (data: string): void => {
        settle();
        resolve(data);
      };
      const fail = (reason: string): void => {
        settle();
        reject(new Error(reason));
      };
      // A failed layout never answers.
      const timer = setTimeout(() => fail(NOT_DRAWN), EXPORT_TIMEOUT_MS);
      this.exporting = { request, done, fail };
      if (this.ready) this.send({ type: 'export', ...request });
    });
  }

  /** Shows the panel where it is; it takes the keyboard only if asked. */
  reveal(takeFocus = false): void {
    this.panel.reveal(undefined, !takeFocus);
  }

  /** The view changed: draw it again. */
  update(): void {
    if (this.ready) this.post();
  }

  /** Another op was probed in the navigation view. */
  showSelection(): void {
    if (this.ready && !this.guarded) this.send({ type: 'selection', selection: this.selection() });
  }

  /**
   * The view's selection, if the graph draws that node or closed group; else
   * the focus. An op a closed group stands for is selected as the group: it
   * never opens by itself.
   */
  private selection(): Selection {
    const { graph, state, selection } = this.view;
    const visible = visibleNodes(graph, state);
    const shown = (id: string) => drawnAs(graph, state, visible, id);
    const selected = selection?.id === undefined ? undefined : shown(selection.id);
    if (selection && selected !== undefined) return { ...selection, id: selected };
    const focus = state.focus && nodeKey(state.focus.node);
    return { id: focus === undefined ? undefined : (shown(focus) ?? focus), direct: false };
  }

  /** The view as a graph, or past the limit only its size: the model itself is costly then. */
  private post(): void {
    if (isEmpty(this.view.state)) {
      // The update that follows draws it.
      void this.navigation.fillEmpty(this.view);
      return;
    }
    const nodes = visibleNodes(this.view.graph, this.view.state).size;
    this.guarded = nodes > NODE_LIMIT && !this.drawLarge;
    if (this.guarded) {
      // Nothing will be drawn to export.
      this.exporting?.fail(NOT_DRAWN);
      const hasFocus = this.view.state.focus !== undefined;
      this.send({ type: 'tooLarge', nodes, limit: NODE_LIMIT, hasFocus });
    } else {
      const quotedOps = quotedNameOps(readSetting<unknown>(QUOTED_NAME_OPS, undefined));
      const model = graphModel(this.view.graph, this.view.state, quotedOps);
      const setting = readSetting<unknown>(INS_AND_OUTS_SETTING, 'grouped');
      const insAndOuts = isInsAndOuts(setting) ? setting : 'grouped';
      this.send({ type: 'show', model, selection: this.selection(), insAndOuts });
    }
  }

  private send(message: ToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  dispose(): void {
    this.panel.dispose();
  }
}

/** Whether the navigation view has hints when no key is held: the graph's code follows it. */
function hintsEnabled(view: vscode.Uri): boolean {
  const enabled = vscode.workspace
    .getConfiguration('editor', { uri: view, languageId: 'mlir' })
    .get<string>('inlayHints.enabled');
  return enabled !== 'off' && enabled !== 'offUnlessPressed';
}

/** After the view's own tab label. */
function titleOf(view: NavView): string {
  return `Graph · ${basename(view.uri.path)}`;
}
