import { basename } from 'node:path';
import * as vscode from 'vscode';
import { dumpRangeAt } from '../../core/dump/dumpRange';
import { parseHeader } from '../../core/dump/header';
import {
  collapseConsumers,
  definitionAt,
  collapseOperand,
  collapseProducers,
  expandConsumers,
  expandProducers,
  focusHere,
  focusOfTarget,
  hasProducers,
  resetView,
  type Target,
  canNextConnection,
  clearTrace,
  nextConnection,
  targetAt,
  traceOptions,
} from '../../core/nav/actions';
import {
  definedValues,
  nodeKey,
  nodeLabel,
  nodeLine,
  nodeOpName,
  pointKey,
  producerPoints,
} from '../../core/nav/dataflow';
import { focusAt } from '../../core/nav/focusAt';
import type { Question } from '../../core/nav/trace';
import {
  type Focus,
  initialState,
  type NavState,
  type RemainingIr,
  sameState,
} from '../../core/nav/navState';
import { rebaseFocus, rebaseState } from '../../core/nav/rebase';
import { shownDocLine, sourceAt } from '../../core/nav/render';
import type { Value } from '../../core/ssa/graph';
import { GraphCache } from '../../core/ssa/graphCache';
import { dumpOfUri, DUMP_SCHEME } from '../dumpDocuments';
import { errorText, type Session } from '../session';
import { setContext } from '../contextKeys';
import { readSetting } from '../settings';
import { NavDecorations } from './navDecorations';
import { type HoverPosition, navHover } from './navHover';
import { NAV_SCHEME, NavDocumentProvider } from './navDocuments';
import { type NavSource, NavView } from './navView';

/** Labels of the Trace to Focus questions (SPEC §5.7). */
const QUESTIONS = {
  source: {
    label: 'Common source',
    detail: 'The nearest op that both the focus and this value depend on',
  },
  meeting: {
    label: 'Meeting point',
    detail: 'The nearest op that depends on both the focus and this value',
  },
} as const;

/** A state change to apply to a view. */
interface Change {
  state: NavState;
  record?: boolean;
  cursorTo?: number;
}

/** Opens navigation views and keeps them in step with their state and source. */
export class Navigation implements vscode.Disposable {
  readonly documents = new NavDocumentProvider();
  private readonly disposables: vscode.Disposable[] = [];
  private nextId = 1;
  private readonly pending = new WeakMap<NavView, Promise<void>>();

  private readonly decorations: NavDecorations;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);

  constructor(
    private readonly session: Session,
    extensionUri: vscode.Uri,
  ) {
    this.decorations = new NavDecorations(vscode.Uri.joinPath(extensionUri, 'media'));
    this.status.command = 'mlirPassLens.viewActions';
    this.status.tooltip = 'Navigation view actions';
    this.disposables.push(
      this.documents,
      this.decorations,
      this.status,
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        this.updateStatus();
        this.updateHistoryContext();
        this.updateCursorContext();
        this.updateDumpContext(editor);
        // A view changed while another editor was active: bring its folds in line.
        const view = this.activeView();
        if (editor && view && view.folded === 'unknown') {
          void this.run(
            view,
            () => undefined,
            () => this.syncFolds(editor, view),
          );
        }
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === vscode.window.activeTextEditor) this.updateCursorContext();
      }),
      vscode.commands.registerCommand('mlirPassLens.viewActions', () => this.pickViewAction()),
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        for (const editor of editors) this.decorate(editor);
      }),
      vscode.workspace.registerTextDocumentContentProvider(NAV_SCHEME, this.documents),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (doc.uri.scheme !== NAV_SCHEME) return;
        clearTimeout(this.documents.get(doc.uri)?.cleanupTimer);
        this.documents.remove(doc.uri);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => this.sourceChanged(e.document)),
      vscode.commands.registerCommand('mlirPassLens.navigateValue', () =>
        this.navigateFromEditor(),
      ),
      ...this.registerActions(),
      vscode.commands.registerCommand('mlirPassLens.toggleRemainingIr', () =>
        this.withActiveView((view) =>
          this.run(view, () => ({
            state: {
              ...view.state,
              remaining: view.state.remaining === 'gaps' ? 'hidden' : 'gaps',
            },
          })),
        ),
      ),
    );
  }

  /** The view actions of SPEC §5.6, each applied to the target under the cursor. */
  private registerActions(): vscode.Disposable[] {
    type Action = (view: NavView, target: Target) => NavState | undefined;
    const actions: Record<string, Action> = {
      expandProducers: (v, t) => expandProducers(v.graph, v.state, t),
      expandOperand: (v, t) => (t.operand ? expandProducers(v.graph, v.state, t) : undefined),
      expandConsumers: (v, t) => expandConsumers(v.graph, v.state, t),
      collapseProducers: (v, t) => collapseProducers(v.state, t),
      collapseOperand: (v, t) => collapseOperand(v.state, t),
      collapseConsumers: (v, t) => collapseConsumers(v.graph, v.state, t),
      focusHere: (v, t) => focusHere(v.graph, v.state, focusOfTarget(v.graph, t)),
    };
    return [
      ...Object.entries(actions).map(([name, action]) =>
        vscode.commands.registerCommand(`mlirPassLens.${name}`, (from?: HoverPosition) => {
          const view = this.viewAt(from);
          if (!view) return;
          // The target is read when the update's turn comes, from the state it applies to.
          return this.run(view, () => {
            const target = this.targetIn(view, from);
            const state = target && action(view, target);
            return state && { state };
          });
        }),
      ),
      vscode.commands.registerCommand('mlirPassLens.traceToFocus', (from?: HoverPosition) =>
        this.traceToFocus(from),
      ),
      vscode.commands.registerCommand('mlirPassLens.nextConnection', (from?: HoverPosition) => {
        const view = this.viewAt(from);
        if (!view) return;
        return this.run(view, () => {
          const state = nextConnection(view.graph, view.state);
          return state && { state };
        });
      }),
      vscode.commands.registerCommand('mlirPassLens.clearTrace', (from?: HoverPosition) => {
        const view = this.viewAt(from);
        if (view) return this.run(view, () => ({ state: clearTrace(view.state) }));
      }),
      vscode.commands.registerCommand(
        'mlirPassLens.openInNewView',
        async (from?: HoverPosition) => {
          const view = this.viewAt(from);
          const target = view && this.targetIn(view, from);
          if (view && target) await this.openNewView(view, focusOfTarget(view.graph, target));
        },
      ),
      // Side-effect free: VS Code also asks on Ctrl+hover and for Peek.
      vscode.languages.registerDefinitionProvider(
        { scheme: NAV_SCHEME },
        { provideDefinition: (doc, position) => this.shownDefinition(doc, position) },
      ),
      vscode.commands.registerCommand('mlirPassLens.goToDefinition', () => this.goToDefinition()),
      vscode.commands.registerCommand('mlirPassLens.revealInSource', () => this.revealInSource()),
      vscode.languages.registerHoverProvider(
        { scheme: NAV_SCHEME },
        {
          provideHover: (doc, position) => {
            const view = this.documents.get(doc.uri);
            return view && navHover(view, position);
          },
        },
      ),
      // Hover link target: Go to Definition at the hovered position.
      vscode.commands.registerCommand('mlirPassLens.goToDefinitionAt', (from: HoverPosition) =>
        this.goToDefinition(from),
      ),
      vscode.commands.registerCommand('mlirPassLens.undo', () => this.stepHistory('undo')),
      vscode.commands.registerCommand('mlirPassLens.redo', () => this.stepHistory('redo')),
      vscode.commands.registerCommand('mlirPassLens.resetView', () =>
        this.withActiveView((view) =>
          this.run(view, () => ({ state: resetView(view.graph, view.state) })),
        ),
      ),
    ];
  }

  /** Trace to Focus (SPEC §5.7) on the value under the cursor, also inside an unfolded gap. */
  private async traceToFocus(from?: HoverPosition): Promise<void> {
    const view = this.viewAt(from);
    const target = view && this.targetIn(view, from);
    if (!view || !target) return;
    const node = focusOfTarget(view.graph, target).node;
    const skip = readSetting('trace.skipTrivialSources', true);
    const found = traceOptions(view.graph, view.state, node, skip);
    if (found.kind === 'none') {
      void vscode.window.showInformationMessage('No connection to the focus.');
      return;
    }
    let question: Question | undefined;
    if (found.kind === 'ask') {
      const choice = await vscode.window.showQuickPick(
        found.options.map((o) => ({ ...QUESTIONS[o.question], question: o.question })),
        { title: 'Trace to Focus' },
      );
      if (!choice) return;
      question = choice.question;
    }
    // Recomputed when the change's turn comes; a source rebuild meanwhile makes the target stale.
    const builds = view.cache.builds;
    await this.run(view, () => {
      if (view.cache.builds !== builds) return undefined;
      const now = traceOptions(view.graph, view.state, node, skip);
      if (now.kind === 'directed') return { state: now.state };
      const option =
        now.kind === 'ask' ? now.options.find((o) => o.question === question) : undefined;
      return option && { state: option.state };
    });
  }

  /** The definition's location when it is already shown (Ctrl+click, Peek). */
  private shownDefinition(
    doc: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Location | undefined {
    const view = this.documents.get(doc.uri);
    const found = view && this.definitionIn(view, position);
    return found && !found.state ? this.locationOf(view, found.value) : undefined;
  }

  /**
   * F12 / the hover link: Go to Definition inside the view (SPEC §5.2). A
   * hidden definition is revealed by expanding that operand (undoable).
   */
  private async goToDefinition(from?: HoverPosition): Promise<void> {
    const view = this.viewAt(from);
    const editor = vscode.window.activeTextEditor;
    if (!view || (!from && !editor)) return;
    const position = from
      ? new vscode.Position(from.line, from.character)
      : editor!.selection.active;
    let value: Value | undefined;
    await this.run(view, () => {
      const found = this.definitionIn(view, position);
      value = found?.value;
      return found?.state && { state: found.state };
    });
    const location = value && this.locationOf(view, value);
    if (location) await vscode.window.showTextDocument(view.uri, { selection: location.range });
  }

  private definitionIn(view: NavView, position: vscode.Position) {
    const line = sourceAt(view.rendered, position.line);
    if (line === undefined) return undefined;
    const isShown = (source: number) => shownDocLine(view.rendered, source) !== undefined;
    return definitionAt(view.graph, view.state, line, position.character, isShown);
  }

  private locationOf(view: NavView, value: Value): vscode.Location | undefined {
    const def = value.span;
    const at = shownDocLine(view.rendered, def.line);
    return at === undefined
      ? undefined
      : new vscode.Location(view.uri, new vscode.Range(at, def.start, at, def.end));
  }

  /** Reveal in Source: the current line in the original dump or file (SPEC §5.2). */
  private async revealInSource(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const view = this.activeView();
    const line = view && editor && sourceAt(view.rendered, editor.selection.active.line);
    if (!view || !editor || line === undefined) return;
    const position = new vscode.Position(
      line + view.source.startLine,
      editor.selection.active.character,
    );
    await vscode.window.showTextDocument(view.source.uri, {
      selection: new vscode.Range(position, position),
      preview: true,
    });
  }

  private async stepHistory(direction: 'undo' | 'redo'): Promise<void> {
    const view = this.activeView();
    const editor = vscode.window.activeTextEditor;
    if (!view || !editor) return;
    await this.run(view, () => {
      const line = sourceAt(view.rendered, editor.selection.active.line);
      const entry =
        direction === 'undo'
          ? view.history.undo(view.state, line)
          : view.history.redo(view.state, line);
      return (
        entry && {
          state: entry.state,
          record: false,
          cursorTo: entry.subjectLine ?? nodeLine(view.state.focus.node),
        }
      );
    });
  }

  /**
   * Context keys for menu entries that apply to what the cursor is on (SPEC §7.5).
   */
  private updateCursorContext(): void {
    const view = this.activeView();
    const target = view && this.targetIn(view);
    const keys = view && target ? cursorKeys(view, target) : {};
    for (const key of CURSOR_KEYS)
      void setContext(`mlirPassLens.cursor.${key}`, keys[key] ?? false);
  }

  /**
   * Open as Dump File applies to a file with dump headers that isn't the
   * loaded source. Checked when the editor changes, not per cursor move:
   * reading a large document is costly.
   */
  private updateDumpContext(editor: vscode.TextEditor | undefined): void {
    const doc = editor?.document;
    const isOtherDump =
      doc !== undefined &&
      doc.uri.scheme === 'file' &&
      doc.uri.fsPath !== this.session.source?.path &&
      doc.getText().includes('// -----// IR Dump');
    void setContext('mlirPassLens.editorIsOtherDump', isOtherDump);
  }

  /** Only the focus op's name, e.g. `◆ linalg.matmul` (SPEC §5.9). */
  private updateStatus(): void {
    const view = this.activeView();
    if (!view) {
      this.status.hide();
      return;
    }
    this.status.text = `◆ ${nodeOpName(view.state.focus.node)}`;
    this.status.show();
  }

  private async pickViewAction(): Promise<void> {
    const view = this.activeView();
    if (!view) return;
    const items = [
      { label: 'Undo', command: 'mlirPassLens.undo', enabled: view.history.canUndo },
      { label: 'Redo', command: 'mlirPassLens.redo', enabled: view.history.canRedo },
      { label: 'Reset View', command: 'mlirPassLens.resetView', enabled: true },
      {
        label: 'Show / Hide Remaining IR',
        command: 'mlirPassLens.toggleRemainingIr',
        enabled: true,
      },
      {
        label: 'Clear Trace',
        command: 'mlirPassLens.clearTrace',
        enabled: view.state.trace !== undefined,
      },
      { label: 'Reveal in Source', command: 'mlirPassLens.revealInSource', enabled: true },
    ].filter((i) => i.enabled);
    const choice = await vscode.window.showQuickPick(items, { title: 'Navigation View' });
    if (choice) await vscode.commands.executeCommand(choice.command);
  }

  private updateHistoryContext(): void {
    const view = this.activeView();
    void setContext('mlirPassLens.canUndo', view?.history.canUndo ?? false);
    void setContext('mlirPassLens.canRedo', view?.history.canRedo ?? false);
    void setContext('mlirPassLens.traceActive', view?.state.trace !== undefined);
    void setContext(
      'mlirPassLens.traceCycles',
      view !== undefined && canNextConnection(view.graph, view.state),
    );
  }

  /** The view a hover link points at, or the active one. */
  private viewAt(from?: HoverPosition): NavView | undefined {
    return from ? this.documents.get(vscode.Uri.parse(from.uri)) : this.activeView();
  }

  /** What the cursor (or a hover link's position) is on, in source coordinates. */
  private targetIn(view: NavView, from?: HoverPosition): Target | undefined {
    const editor = vscode.window.activeTextEditor;
    const cursor = from ? new vscode.Position(from.line, from.character) : editor?.selection.active;
    const line = cursor && sourceAt(view.rendered, cursor.line);
    return line === undefined ? undefined : targetAt(view.graph, line, cursor!.character);
  }

  /** The view shown in the active editor, if it is a navigation view. */
  activeView(): NavView | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    return uri?.scheme === NAV_SCHEME ? this.documents.get(uri) : undefined;
  }

  private async withActiveView(action: (view: NavView) => Promise<void>): Promise<void> {
    const view = this.activeView();
    if (view) await action(view);
  }

  /** Navigate Value: a new view focused on the value or op under the cursor (SPEC §5.1). */
  private async navigateFromEditor(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const doc = editor.document;
    const lines = doc.getText().split(/\r?\n/);
    const cursor = editor.selection.active;
    // Single-file dumps: only the dump that holds the cursor is analysed.
    const range = dumpRangeAt(lines, cursor.line);
    const cache = new GraphCache(lines.slice(range.start, range.end + 1).join('\n'));
    const focus = focusAt(cache.graph, cursor.line - range.start, cursor.character);
    if (!focus) {
      void vscode.window.showInformationMessage(
        'Put the cursor on an SSA value or an op line first.',
      );
      return;
    }
    const label = this.sourceLabel(doc, lines, range.start);
    await this.open(this.createView({ uri: doc.uri, startLine: range.start, label }, cache, focus));
  }

  /** Opens a view on `focus` in a new tab with its own state (Open in New View, SPEC §5.6). */
  async openNewView(from: NavView, focus: Focus): Promise<void> {
    // Its own cache, so a source edit rebuilds and rebases each view once.
    const cache = new GraphCache(from.graph.structure.scanned.lines.join('\n'));
    await this.open(
      this.createView(from.source, cache, rebaseFocus(from.graph, cache.graph, focus)),
    );
  }

  private createView(source: NavSource, cache: GraphCache, focus: Focus): NavView {
    const remaining = readSetting<RemainingIr>('navigation.remainingIr', 'gaps');
    const focusName = focus.value?.name ?? nodeLabel(cache.graph, focus.node);
    const title = `${focusName} · ${source.label}`.replace(/[/\\]/g, '_');
    // A .mlir path lets the MLIR language extension highlight the view.
    const name = title.endsWith('.mlir') ? title : `${title}.mlir`;
    const uri = vscode.Uri.from({ scheme: NAV_SCHEME, path: `/${this.nextId++}/${name}` });
    return new NavView(uri, source, cache, initialState(cache.graph, focus, remaining));
  }

  private async open(view: NavView): Promise<void> {
    this.documents.add(view);
    const beside = readSetting('navigation.openBeside', false);
    const doc = await vscode.workspace.openTextDocument(view.uri);
    const editor = await vscode.window.showTextDocument(doc, {
      viewColumn: beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
      preview: false,
    });
    this.decorate(editor);
    this.updateStatus();
    await this.syncFolds(editor, view);
  }

  /**
   * Runs a change on a view after the ones before it. `compute` reads the
   * view's state and graph only when its turn comes, so rapid commands and
   * source edits never build on a state that is about to be replaced. User
   * changes are recorded for undo (SPEC §5.8); `cursorTo` puts the cursor
   * on a source line afterwards. A change that keeps the state is dropped.
   */
  run(view: NavView, compute: () => Change | undefined, also?: () => Promise<void>): Promise<void> {
    const task = async (): Promise<void> => {
      const change = compute();
      if (change && !sameState(change.state, view.state)) await this.applyUpdate(view, change);
      if (also) await also();
    };
    const next = (this.pending.get(view) ?? Promise.resolve())
      .then(task)
      .catch((error: unknown) => {
        // One failed update must not block the view's later ones.
        void vscode.window.showErrorMessage(`Navigation view update failed: ${errorText(error)}`);
      });
    this.pending.set(view, next);
    return next;
  }

  /**
   * Applies a state to a view. In gaps mode the text stays the same (the
   * whole dump), so only the folds change. A text change (switching the
   * remaining-IR mode) re-renders the document.
   */
  private async applyUpdate(view: NavView, change: Change): Promise<void> {
    const { state, ...options } = change;
    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === view.uri.toString(),
    );
    const cursorLine = editor && sourceAt(view.rendered, editor.selection.active.line);
    const cursorColumn = editor?.selection.active.character ?? 0;
    if (options.record ?? true) view.history.record(view.state, cursorLine);
    const oldText = view.rendered.text;
    view.setState(state);
    this.updateHistoryContext();
    this.updateStatus();
    this.updateCursorContext();
    const textChanged = view.rendered.text !== oldText;
    if (textChanged) {
      // Fold ranges belong to the old text: drop them before it changes.
      if (view.folded !== 'empty') {
        if (editor && editor === vscode.window.activeTextEditor) {
          await clearFolds(editor);
          view.folded = 'empty';
        } else {
          view.folded = 'unknown';
        }
      }
      this.documents.refresh(view);
    }
    if (!editor) {
      if (view.folded !== 'empty') view.folded = 'unknown';
      return;
    }
    if (textChanged) await waitForContent(editor.document, view.rendered.text);
    await this.syncFolds(editor, view);
    if (options.cursorTo !== undefined) {
      // Back on the op the change was about if it's still visible, else on the focus.
      if (!placeCursor(editor, view, options.cursorTo)) {
        placeCursor(editor, view, nodeLine(view.state.focus.node));
      }
    } else if (cursorLine !== undefined) {
      placeCursor(editor, view, cursorLine, cursorColumn);
    }
    this.decorate(editor);
  }

  /**
   * Makes the editor's folds match the rendered gaps (folded by default,
   * SPEC §5.2), using manual fold ranges, which apply at once. A gap the
   * user opened stays open, since unchanged gaps are left alone. Removing a
   * manual range makes VS Code recompute its folds (~300 ms) before the
   * next one can be created, so gaps that went away are only unfolded here
   * and removed later, when the view is idle.
   */
  private async syncFolds(editor: vscode.TextEditor, view: NavView): Promise<void> {
    // Fold commands act on the active editor; others are synced when they become active.
    if (editor !== vscode.window.activeTextEditor || !view.shows(editor.document)) {
      if (view.folded !== 'empty') view.folded = 'unknown';
      return;
    }
    // Clearing costs a fold recompute before the next create, so only when needed.
    if (view.folded === 'unknown') await clearFolds(editor);
    if (typeof view.folded === 'string') {
      view.folded = new Set();
      view.staleFolds.clear();
    }
    const folded = view.folded;
    const wanted = new Map(view.rendered.gaps.map((g) => [gapKey(g), g]));
    const selections = editor.selections;
    const atLines = (keys: string[]) =>
      keys.map((k) => new vscode.Selection(gapLine(k), 0, gapLine(k), 0));

    const gone = [...folded].filter((k) => !wanted.has(k));
    if (gone.length > 0) {
      editor.selections = atLines(gone);
      await vscode.commands.executeCommand('editor.unfold', { levels: 1 });
      for (const k of gone) view.staleFolds.add(k);
    }
    const fresh = [...wanted.keys()].filter((k) => !folded.has(k));
    const reused = fresh.filter((k) => view.staleFolds.has(k));
    if (reused.length > 0) {
      editor.selections = atLines(reused);
      await vscode.commands.executeCommand('editor.fold', { levels: 1 });
      for (const k of reused) view.staleFolds.delete(k);
    }
    const created = fresh.filter((k) => !reused.includes(k));
    if (created.length > 0) {
      const doc = editor.document;
      editor.selections = created.map((k) => {
        const g = wanted.get(k)!;
        return new vscode.Selection(
          g.line,
          0,
          g.end,
          doc.lineAt(Math.min(g.end, doc.lineCount - 1)).text.length,
        );
      });
      await vscode.commands.executeCommand('editor.createFoldingRangeFromSelection');
    }
    editor.selections = selections;
    view.folded = new Set(wanted.keys());
    if (view.staleFolds.size > 0) this.scheduleFoldCleanup(editor, view);
  }

  /** Removes stale fold ranges once the view has been quiet for a moment. */
  private scheduleFoldCleanup(editor: vscode.TextEditor, view: NavView): void {
    clearTimeout(view.cleanupTimer);
    view.cleanupTimer = setTimeout(() => {
      void this.run(
        view,
        () => undefined,
        async () => {
          if (editor !== vscode.window.activeTextEditor || typeof view.folded === 'string') return;
          // A range starting on a current gap's line would take that gap's fold with it.
          const busy = new Set([...view.folded].map(gapLine));
          const removable = [...view.staleFolds].filter((k) => !busy.has(gapLine(k)));
          if (removable.length === 0) return;
          const selections = editor.selections;
          editor.selections = removable.map(
            (k) => new vscode.Selection(gapLine(k), 0, gapLine(k), 0),
          );
          await vscode.commands.executeCommand('editor.removeManualFoldingRanges');
          editor.selections = selections;
          for (const k of removable) view.staleFolds.delete(k);
        },
      );
    }, FOLD_CLEANUP_DELAY_MS);
  }

  private decorate(editor: vscode.TextEditor): void {
    const view =
      editor.document.uri.scheme === NAV_SCHEME
        ? this.documents.get(editor.document.uri)
        : undefined;
    if (view?.shows(editor.document)) {
      this.decorations.apply(editor, view.styles, view.rendered.gaps);
    }
  }

  /**
   * A source document changed: rebuild the graph of views on it and carry
   * their state over (SPEC §6 intro). If the focus is gone, keep the last
   * good view and say so.
   */
  private sourceChanged(doc: vscode.TextDocument): void {
    if (doc.uri.scheme === NAV_SCHEME) return;
    for (const view of this.documents.all()) {
      if (view.detached || view.source.uri.toString() !== doc.uri.toString()) continue;
      // Queued, so the graph and the state it is rebased from always match.
      void this.run(view, () => {
        const lines = doc.getText().split(/\r?\n/);
        const range = dumpRangeAt(lines, Math.min(view.source.startLine, lines.length - 1));
        const old = view.graph;
        if (!view.cache.update(lines.slice(range.start, range.end + 1).join('\n')))
          return undefined;
        view.source.startLine = range.start;
        const state = rebaseState(old, view.graph, view.state);
        if (state) {
          view.history.map((s) => rebaseState(old, view.graph, s));
          return { state, record: false };
        }
        // Keep the last good view, and stop following the source until the user decides.
        view.cache.rollback();
        view.detached = true;
        void vscode.window
          .showWarningMessage(
            'The focus of a navigation view no longer exists in its source.',
            'Close',
            'Pick new focus',
          )
          .then((choice) => this.focusLost(view, choice));
        return undefined;
      });
    }
  }

  private async focusLost(view: NavView, choice: string | undefined): Promise<void> {
    if (choice === 'Close') {
      const tab = vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .find(
          (t) =>
            t.input instanceof vscode.TabInputText &&
            t.input.uri.toString() === view.uri.toString(),
        );
      if (tab) await vscode.window.tabGroups.close(tab);
    } else if (choice === 'Pick new focus') {
      await vscode.window.showTextDocument(view.source.uri);
      void vscode.window.showInformationMessage(
        'Put the cursor on a value and run Navigate Value.',
      );
    }
  }

  /** The pass argument of the dump, or the file name (SPEC §5.1 tab title). */
  private sourceLabel(doc: vscode.TextDocument, lines: readonly string[], start: number): string {
    if (doc.uri.scheme === DUMP_SCHEME) {
      const dump = dumpOfUri(this.session, doc.uri);
      if (dump) return dump.header.passArg;
    }
    if (start > 0) {
      const header = parseHeader(lines[start - 1]!);
      if (header.passArg) return header.passArg;
    }
    return basename(doc.uri.path);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** Resolves once the document holds `text` (or after a short timeout). */
function waitForContent(doc: vscode.TextDocument, text: string): Promise<void> {
  if (doc.getText() === text) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === doc && doc.getText() === text) done();
    });
    const timer = setTimeout(done, 1000);
  });
}

/** Puts the cursor on a source line if the view shows it (not in a gap); returns whether it did. */
function placeCursor(
  editor: vscode.TextEditor,
  view: NavView,
  source: number,
  character = 0,
): boolean {
  const doc = shownDocLine(view.rendered, source);
  if (doc === undefined) return false;
  const position = new vscode.Position(doc, character);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
  return true;
}

/** Identifies a gap by its fold range. */
function gapKey(gap: { line: number; end: number }): string {
  return `${gap.line}:${gap.end}`;
}

function gapLine(key: string): number {
  return Number(key.split(':')[0]);
}

/** Quiet time before stale fold ranges are removed (removal stalls the next fold change). */
const FOLD_CLEANUP_DELAY_MS = 1500;

const CURSOR_KEYS = [
  'canExpandProducers',
  'onOperand',
  'canExpandConsumers',
  'producersExpanded',
  'operandExpanded',
  'consumersExpanded',
  'onFocus',
] as const;

/** Which actions apply to the target under the cursor. */
function cursorKeys(
  view: NavView,
  target: Target,
): Partial<Record<(typeof CURSOR_KEYS)[number], boolean>> {
  const { graph, state } = view;
  const points = state.points;
  const producers = producerPoints(graph, target.node);
  const consumers = definedValues(graph, target.node).filter((v) => v.uses.length > 0);
  const operandKey =
    target.operand &&
    pointKey({ kind: 'operand', op: target.operand.op.op, slot: target.operand.slot });
  return {
    canExpandProducers: hasProducers(graph, { ...target, operand: undefined }),
    onOperand: target.operand !== undefined,
    canExpandConsumers: consumers.length > 0,
    producersExpanded: producers.some((p) => points.has(pointKey(p))),
    operandExpanded: operandKey !== undefined && points.has(operandKey),
    consumersExpanded: consumers.some((v) => points.has(pointKey({ kind: 'consumers', value: v }))),
    onFocus: nodeKey(target.node) === nodeKey(state.focus.node),
  };
}

/** Removes every manual fold range (and so every fold this extension made) in the editor. */
async function clearFolds(editor: vscode.TextEditor): Promise<void> {
  const selections = editor.selections;
  const last = editor.document.lineCount - 1;
  editor.selections = [new vscode.Selection(0, 0, last, editor.document.lineAt(last).text.length)];
  await vscode.commands.executeCommand('editor.removeManualFoldingRanges');
  editor.selections = selections;
}
