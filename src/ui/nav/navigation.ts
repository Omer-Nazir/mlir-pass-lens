import { basename } from 'node:path';
import * as vscode from 'vscode';
import { dumpRangeAt } from '../../core/dump/dumpRange';
import { DUMP_HEADER_PREFIX, parseHeader } from '../../core/dump/header';
import {
  type ApplicableActions,
  applicableActions,
  canNextConnection,
  clearTrace,
  collapseConsumers,
  collapseOperand,
  collapseProducers,
  definitionAt,
  expandConsumers,
  expandProducers,
  focusHere,
  focusOnly,
  focusOfTarget,
  hideNode,
  hideNodes,
  openRegion,
  closeRegion,
  collapseRegions,
  expandRegions,
  nextConnection,
  resetView,
  type Target,
  targetAt,
  toggleLoop,
  toggleWay,
  type BadgeWay,
  type Levels,
  traceOptions,
  expandLevels,
  showLevels,
  wholeGraph,
  pinNode,
  pinNodes,
  pinsAlone,
  unfocus,
  unhideAll,
  unhideNodes,
  unpinAll,
  unpinNode,
  unpinNodes,
} from '../../core/nav/actions';
import { shownHidden } from '../../core/nav/hiddenNodes';
import {
  definedValues,
  type Node,
  nodeKey,
  nodeLabel,
  nodeLine,
  nodeOpName,
} from '../../core/nav/dataflow';
import { flashNodes } from '../../core/nav/flash';
import { focusAt } from '../../core/nav/focusAt';
import type { FocusMatch } from '../../core/nav/matchFocus';
import type { Question } from '../../core/nav/trace';
import {
  type Focus,
  initialState,
  isEmpty,
  type NavState,
  sameState,
  visibleNodes,
} from '../../core/nav/navState';
import { type Selection, toggled } from '../../core/nav/selection';
import { rebaseFocus, rebaseState } from '../../core/nav/rebase';
import { loadState } from '../../core/nav/savedState';
import { addTags, setTags } from '../../core/nav/tags';
import { shownDocLine, sourceAt } from '../../core/nav/render';
import type { GraphOptions, Value } from '../../core/ssa/graph';
import { GraphCache } from '../../core/ssa/graphCache';
import { dumpOfUri, DUMP_SCHEME, restoredSource } from '../dumpDocuments';
import { errorText, type Session } from '../session';
import { setContext } from '../contextKeys';
import { readSetting } from '../settings';
import { ArgumentHints } from './argumentHints';
import { Flash } from './flash';
import { GapFolds, scrollAnchor, scrollTo } from './gapFolds';
import { HideLocations } from './hideLocations';
import { clickable, NavDecorations } from './navDecorations';
import { askLevels } from './askLevels';
import { askTags } from './askTags';
import { type HoverPosition, hoverPosition, type LevelsLink, navHover } from './navHover';
import type { NodeAction, NodesAction, ViewAction } from '../../core/graph/graphMessages';
import { NAV_SCHEME, NavDocumentProvider, viewNumber } from './navDocuments';
import { type NavSource, NavView } from './navView';
import { SavedViews } from './savedViews';

/** Labels of the Trace to Focus questions. */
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
/** A view action on the op or value it was asked for on. */
type Action = (view: NavView, target: Target) => NavState | undefined;

/** Focus Here; Open in Graph runs it too. */
const focusAction: Action = (v, t) => focusHere(v.graph, v.state, focusOfTarget(v.graph, t));

/** The view actions, each applied to a target: the one under the cursor, a hover link's or a graph node's. */
const actions: Record<string, Action> = {
  expandProducers: (v, t) => expandProducers(v.graph, v.state, t),
  expandOperand: (v, t) => (t.operand ? expandProducers(v.graph, v.state, t) : undefined),
  expandConsumers: (v, t) => expandConsumers(v.graph, v.state, t),
  collapseProducers: (v, t) => collapseProducers(v.graph, v.state, t),
  collapseOperand: (v, t) => collapseOperand(v.graph, v.state, t),
  collapseConsumers: (v, t) => collapseConsumers(v.graph, v.state, t),
  focusHere: focusAction,
  hide: (v, t) => hideNode(v.graph, v.state, t),
  unhide: (v, t) => unhideNodes(v.state, [t.node]),
  openRegion: (v, t) => openRegion(v.graph, v.state, t),
  closeRegion: (v, t) => closeRegion(v.graph, v.state, t),
};

/** The actions on a view as a whole, from its graph's menus; showing hidden nodes is no change to its state. */
const viewActions: Record<
  Exclude<ViewAction, 'showHiddenNodes' | 'hideHiddenNodes'>,
  (view: NavView) => NavState
> = {
  showWholeGraph: (v) => wholeGraph(v.graph, v.state),
  showOnlyFocus: (v) => focusOnly(v.state),
  collapseRegions: (v) => collapseRegions(v.graph, v.state, 'one'),
  collapseAllRegions: (v) => collapseRegions(v.graph, v.state, 'all'),
  expandRegions: (v) => expandRegions(v.graph, v.state, 'one'),
  expandAllRegions: (v) => expandRegions(v.graph, v.state, 'all'),
  unfocus: (v) => unfocus(v.graph, v.state),
  unpinAll: (v) => unpinAll(v.state),
  unhideAll: (v) => unhideAll(v.state),
};

/** The actions on several nodes at once, from the graph's menu of marked nodes. */
const nodesActions: Record<NodesAction, (view: NavView, nodes: readonly Node[]) => NavState> = {
  hide: (v, nodes) => hideNodes(v.graph, v.state, nodes),
  pin: (v, nodes) => pinNodes(v.graph, v.state, nodes),
  unpin: (v, nodes) => unpinNodes(v.state, nodes),
};

/** What the graph does to one of its nodes: its badge, its Levels menu, or another menu action. */
export type NodeCommand =
  | { kind: 'toggle'; way: BadgeWay }
  | { kind: 'levels'; way: BadgeWay; levels: Levels | 'custom' }
  | { kind: NodeAction };

interface Change {
  state: NavState;
  record?: boolean;
  cursorTo?: number;
}

/** How a new view builds its graph: whether walks follow memory, as set when it opens. */
function graphOptions(): GraphOptions {
  return { memory: readSetting('navigation.memoryFlow', true) };
}

/** How long after the definition provider answers a cursor landing on a hidden definition counts as Ctrl+click. */
const HIDDEN_DEFINITION_MS = 5000;

/** A hidden definition the definition provider gave for the use at `position`. */
interface HiddenDefinition {
  view: NavView;
  location: vscode.Location;
  position: vscode.Position;
  at: number;
}

/** Opens navigation views and keeps them in step with their state and source. */
export class Navigation implements vscode.Disposable {
  readonly documents = new NavDocumentProvider((uri) => this.viewFor(uri));
  private readonly disposables: vscode.Disposable[] = [];
  private readonly saved: SavedViews;
  /** Views from before a window reload being made again, by URI. */
  private readonly restoring = new Map<string, Promise<NavView | undefined>>();
  /** Views whose tab is still to open. */
  private readonly opening = new Set<NavView>();
  private readonly pending = new WeakMap<NavView, Promise<void>>();
  /** A hidden definition the definition provider pointed at; revealed if the cursor goes there. */
  private hiddenDefinition: HiddenDefinition | undefined;

  private readonly decorations = new NavDecorations();
  private readonly argumentHints = new ArgumentHints(this.documents);
  private readonly flash = new Flash();
  private readonly hideLocations = new HideLocations(() => this.locationsToggled());
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  private readonly updated = new vscode.EventEmitter<NavView>();
  /** A view got a new state (or, after a source edit, a new graph). */
  readonly onDidUpdateView = this.updated.event;

  private readonly replaced = new vscode.EventEmitter<{ from: NavView; to: NavView }>();
  /** A view took another's place (a step to the next or previous pass); the old one closes next. */
  readonly onDidReplaceView = this.replaced.event;

  private readonly selected = new vscode.EventEmitter<NavView>();
  /** Another op was probed in a view, from the view itself. */
  readonly onDidSelect = this.selected.event;

  constructor(
    private readonly session: Session,
    workspaceState: vscode.Memento,
  ) {
    this.saved = new SavedViews(workspaceState);
    this.updateDumpContext(vscode.window.activeTextEditor);
    this.status.command = 'mlirPassLens.viewActions';
    this.status.tooltip = 'Navigation view actions';
    this.disposables.push(
      this.documents,
      this.updated,
      this.replaced,
      this.selected,
      this.decorations,
      this.argumentHints,
      vscode.languages.registerInlayHintsProvider({ scheme: NAV_SCHEME }, this.argumentHints),
      this.flash,
      this.hideLocations,
      this.status,
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        this.updateStatus();
        this.updateHistoryContext();
        this.updateCursorContext();
        this.updateDumpContext(editor);
        // A view changed while another editor was active: catch up now.
        const view = this.activeView();
        if (editor && view) void this.enqueue(view, () => this.activated(editor, view));
      }),
      session.onDidChange(() => this.updateDumpContext(vscode.window.activeTextEditor)),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        const editor = vscode.window.activeTextEditor;
        if (doc === editor?.document) this.updateDumpContext(editor);
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === vscode.window.activeTextEditor) this.updateCursorContext();
        if (e.kind === vscode.TextEditorSelectionChangeKind.Mouse) this.badgeClicked(e);
        this.revealHiddenDefinition(e);
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges((e) => this.foldsSeen(e.textEditor)),
      vscode.commands.registerCommand('mlirPassLens.viewActions', () => this.pickViewAction()),
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        for (const editor of editors) this.decorate(editor);
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (doc.uri.scheme === NAV_SCHEME) this.dropClosed();
      }),
      vscode.window.tabGroups.onDidChangeTabs((e) => {
        if (e.closed.length > 0) this.dropClosed();
      }),
      vscode.workspace.onDidChangeTextDocument((e) => this.sourceChanged(e.document)),
      vscode.commands.registerCommand('mlirPassLens.navigateValue', async () => {
        await this.navigateFromEditor();
      }),
      vscode.commands.registerCommand('mlirPassLens.openNavigationView', async () => {
        await this.openUnfocused();
      }),
      vscode.commands.registerCommand('mlirPassLens.showRawDump', () => this.showRawDump()),
      ...this.registerActions(),
      vscode.commands.registerCommand('mlirPassLens.collapseIr', () => this.setCollapsed(true)),
      vscode.commands.registerCommand('mlirPassLens.showAllIr', () => this.setCollapsed(false)),
      vscode.commands.registerCommand('mlirPassLens.showHiddenNodes', () =>
        this.withActiveView((view) => this.showHidden(view, true)),
      ),
      vscode.commands.registerCommand('mlirPassLens.hideHiddenNodes', () =>
        this.withActiveView((view) => this.showHidden(view, false)),
      ),
      vscode.commands.registerCommand('mlirPassLens.unhideAll', () =>
        this.withActiveView((view) => this.viewCommand(view, 'unhideAll')),
      ),
    );
  }

  /** The view actions as commands, each applied to the target under the cursor or a hover link's. */
  private registerActions(): vscode.Disposable[] {
    /** A command that acts where a hover link says, else at the cursor. */
    const command = (id: string, run: (from: HoverPosition | undefined) => unknown) =>
      vscode.commands.registerCommand(id, (argument?: unknown) => run(hoverPosition(argument)));
    return [
      ...Object.entries(actions).map(([name, action]) =>
        command(`mlirPassLens.${name}`, (from) => {
          const view = this.viewAt(from);
          if (view) return this.fromHover(from, () => this.runAction(view, action, from));
        }),
      ),
      vscode.commands.registerCommand('mlirPassLens.expandLevels', (link: LevelsLink) => {
        const view = this.viewAt(link);
        if (!view) return;
        return this.fromHover(link, async () => {
          const levels = link.levels === 'custom' ? await askLevels(link.way) : link.levels;
          if (levels === undefined) return;
          await this.runAction(
            view,
            (v, t) => showLevels(v.graph, v.state, t.node, link.way, levels),
            link,
          );
        });
      }),
      command('mlirPassLens.traceToFocus', (from) => {
        const view = this.viewAt(from);
        if (view) return this.fromHover(from, () => this.traceToFocus(from));
      }),
      // Probe was called Select: the id stays, as keys may be bound to it.
      command('mlirPassLens.toggleSelect', (from) => {
        const view = this.viewAt(from);
        if (view) return this.fromHover(from, () => this.toggleProbe(view, from));
      }),
      command('mlirPassLens.nextConnection', (from) => {
        const view = this.viewAt(from);
        if (!view) return;
        return this.fromHover(from, () =>
          this.run(view, () => {
            const state = nextConnection(view.graph, view.state);
            return state && { state };
          }),
        );
      }),
      command('mlirPassLens.clearTrace', (from) => {
        const view = this.viewAt(from);
        if (!view) return;
        return this.fromHover(from, () =>
          this.run(view, () => ({ state: clearTrace(view.state) })),
        );
      }),
      command('mlirPassLens.openInNewView', async (from) => {
        const view = this.viewAt(from);
        const target = view && this.targetIn(view, from);
        if (view && target) await this.openNewView(view, focusOfTarget(view.graph, target));
      }),
      // Changes no state: VS Code also asks on Ctrl+hover and for Peek. A hidden
      // definition is revealed only once the cursor lands on it (Ctrl+click).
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
      vscode.commands.registerCommand('mlirPassLens.undo', () => this.stepActive('undo')),
      vscode.commands.registerCommand('mlirPassLens.redo', () => this.stepActive('redo')),
      vscode.commands.registerCommand('mlirPassLens.resetView', () =>
        this.withActiveView((view) =>
          this.run(view, () => ({ state: resetView(view.graph, view.state) })),
        ),
      ),
    ];
  }

  /**
   * Runs an action; when a hover link started it, closes the hover first.
   * VS Code never redraws an open hover, so it would keep offering what the
   * action just did.
   */
  private async fromHover(
    from: HoverPosition | undefined,
    action: () => Promise<void>,
  ): Promise<void> {
    if (from) await vscode.commands.executeCommand('editor.action.hideHover');
    await action();
  }

  /** Runs an action on the target at `from` (else under the cursor). */
  private runAction(view: NavView, action: Action, from?: HoverPosition): Promise<void> {
    // The target is read when the update's turn comes, from the state it applies to.
    return this.run(view, () => {
      const target = this.targetIn(view, from);
      const state = target && action(view, target);
      return state && { state };
    });
  }

  /**
   * Probe / Clear Probe: the op (or argument) at `from`, else at the cursor: the
   * one the line shows, also when the cursor is on an operand. On no op, the
   * probe goes.
   */
  private toggleProbe(view: NavView, from?: HoverPosition): Promise<void> {
    return this.enqueue(view, () => {
      const target = this.targetIn(view, from);
      const { focus } = view.state;
      this.applySelection(
        view,
        target && toggled(view.selection, nodeKey(target.node), focus && nodeKey(focus.node)),
      );
      this.selected.fire(view);
      return Promise.resolve();
    });
  }

  private clearSelection(view: NavView): Promise<void> {
    return this.enqueue(view, () => {
      this.applySelection(view, undefined);
      this.selected.fire(view);
      return Promise.resolve();
    });
  }

  /** A node was probed in a view's graph, which shows it already, or its probe cleared. */
  probe(view: NavView, selection: Selection): Promise<void> {
    return this.enqueue(view, () => {
      this.applySelection(view, selection);
      return Promise.resolve();
    });
  }

  /** Only colours change: not the state, so there is nothing to undo, save or fold. */
  private applySelection(view: NavView, selection: Selection | undefined): void {
    view.select(selection);
    const editor = this.editorOf(view);
    if (editor) this.decorate(editor);
  }

  /** A click on an op's ▲ or ▼ badge expands that op's producers or consumers, or collapses them. */
  private badgeClicked(e: vscode.TextEditorSelectionChangeEvent): void {
    const editor = e.textEditor;
    const view = this.viewOf(editor);
    const [click] = e.selections;
    if (!view?.shows(editor.document) || e.selections.length !== 1 || !click?.isEmpty) return;
    const { line, character } = click.active;
    const badge = view.styles.badges.get(line);
    // The badge is drawn before column 0: a click on it lands there.
    if (!badge || !clickable(badge) || character !== 0) return;
    // The cursor leaves column 0, else the next click on the badge would move
    // nothing and report no selection change; the op's first name is the target.
    const start = editor.document.lineAt(line).firstNonWhitespaceCharacterIndex;
    const from = { view: viewNumber(view.uri), line, character: start };
    const cursor = Math.max(start, 1);
    editor.selection = new vscode.Selection(line, cursor, line, cursor);
    const role = badge.role;
    void this.runAction(
      view,
      (v, t) =>
        role === 'loop'
          ? toggleLoop(v.graph, v.state, t.node)
          : toggleWay(v.graph, v.state, t.node, role === 'producer' ? 'producers' : 'consumers'),
      from,
    );
  }

  /** Trace to Focus on the value under the cursor, also inside an unfolded gap. */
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
    // Also when the trace was there already: its colours are what was asked for.
    if (view.selection) await this.clearSelection(view);
  }

  /** The definition's location when it is already shown (Ctrl+click, Peek). */
  private shownDefinition(
    doc: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Location | undefined {
    const view = this.documents.get(doc.uri);
    const found = view && this.definitionIn(view, position);
    if (!found) return undefined;
    if (!found.state) return this.locationOf(view, found.value);
    // Hidden: its line is in the document, folded into a gap. Point there; if
    // the cursor follows (Ctrl+click), the view expands to show it, as F12 does.
    const location = this.locationOf(view, found.value, true);
    if (location) {
      this.hiddenDefinition = { view, location, position, at: Date.now() };
    }
    return location;
  }

  /**
   * Ctrl+click on a use whose definition is hidden: the editor moved the
   * cursor to the start of the definition the provider gave (with the IR
   * collapsed, a folded line nothing else puts it on). Expand that operand,
   * the same change F12 makes (undoable).
   */
  private revealHiddenDefinition(e: vscode.TextEditorSelectionChangeEvent): void {
    const pending = this.hiddenDefinition;
    if (!pending) return;
    const { view, location, position, at } = pending;
    if (Date.now() - at > HIDDEN_DEFINITION_MS) {
      this.hiddenDefinition = undefined;
      return;
    }
    const [selection] = e.selections;
    if (
      e.textEditor.document.uri.toString() !== location.uri.toString() ||
      e.selections.length !== 1 ||
      !selection?.isEmpty ||
      !selection.active.isEqual(location.range.start)
    ) {
      return;
    }
    this.hiddenDefinition = undefined;
    const builds = view.cache.builds;
    void this.run(view, () => {
      // Read again when the change's turn comes; a source rebuild meanwhile makes it stale.
      if (view.cache.builds !== builds) return undefined;
      const found = this.definitionIn(view, position);
      return found?.state && { state: found.state };
    });
  }

  /**
   * F12 / the hover link: Go to Definition inside the view. A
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

  /** Where a value is defined in the view's document: only if shown, unless `hidden` allows a folded line. */
  private locationOf(view: NavView, value: Value, hidden = false): vscode.Location | undefined {
    const def = value.span;
    const at = hidden
      ? view.rendered.docLineOf.get(def.line)
      : shownDocLine(view.rendered, def.line);
    return at === undefined
      ? undefined
      : new vscode.Location(view.uri, new vscode.Range(at, def.start, at, def.end));
  }

  /** Reveal in Source: the current line in the original dump or file. */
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

  private stepActive(direction: 'undo' | 'redo'): Promise<void> {
    const view = this.activeView();
    return view ? this.stepHistory(view, direction) : Promise.resolve();
  }

  /** Undo or redo in a view, also while another editor (its graph) has the keyboard. */
  async stepHistory(view: NavView, direction: 'undo' | 'redo'): Promise<void> {
    await this.run(view, () => {
      const editor = this.editorOf(view);
      const line = editor && sourceAt(view.rendered, editor.selection.active.line);
      const entry =
        direction === 'undo'
          ? view.history.undo(view.state, line)
          : view.history.redo(view.state, line);
      return (
        entry && {
          state: entry.state,
          record: false,
          cursorTo: entry.subjectLine ?? (view.state.focus && nodeLine(view.state.focus.node)),
        }
      );
    });
  }

  /**
   * Context keys for menu entries that apply to what the cursor is on.
   */
  private updateCursorContext(): void {
    const view = this.activeView();
    const target = view && this.targetIn(view);
    const applicable =
      view && target ? applicableActions(view.graph, view.state, target) : undefined;
    for (const key of CURSOR_KEYS)
      void setContext(`mlirPassLens.cursor.${key}`, applicable?.[key] ?? false);
    // Open in Graph: on any op or value.
    void setContext('mlirPassLens.cursor.onNode', applicable !== undefined);
    void setContext(
      'mlirPassLens.cursor.hidden',
      view !== undefined &&
        target !== undefined &&
        view.showsHidden &&
        view.state.hidden.has(nodeKey(target.node)),
    );
  }

  /**
   * Open as Dump File applies to a file with dump headers that isn't open in
   * the pass list. Checked when the editor changes, not per cursor move:
   * reading a large document is costly.
   */
  private updateDumpContext(editor: vscode.TextEditor | undefined): void {
    const doc = editor?.document;
    const isOtherDump =
      doc !== undefined &&
      doc.uri.scheme === 'file' &&
      !this.session.sources.some((s) => s.source.path === doc.uri.fsPath) &&
      doc.getText().includes(DUMP_HEADER_PREFIX);
    void setContext('mlirPassLens.editorIsOtherDump', isOtherDump);
  }

  /** Only the focus op's name, e.g. `◆ linalg.matmul`; nothing before there is a focus. */
  private updateStatus(): void {
    const focus = this.activeView()?.state.focus;
    if (!focus) {
      this.status.hide();
      return;
    }
    this.status.text = `◆ ${nodeOpName(focus.node)}`;
    this.status.show();
  }

  private async pickViewAction(): Promise<void> {
    const view = this.activeView();
    if (!view) return;
    const hasLocations = anyLocations(view);
    const hasHidden = shownHidden(view.graph, view.state).size > 0;
    const items = [
      { label: 'Undo', command: 'mlirPassLens.undo', enabled: view.history.canUndo },
      { label: 'Redo', command: 'mlirPassLens.redo', enabled: view.history.canRedo },
      { label: 'Unfocus', command: 'mlirPassLens.unfocus', enabled: true },
      { label: 'Reset View', command: 'mlirPassLens.resetView', enabled: true },
      view.collapsed
        ? { label: 'Show All IR', command: 'mlirPassLens.showAllIr', enabled: true }
        : { label: 'Collapse IR', command: 'mlirPassLens.collapseIr', enabled: true },
      view.hidesLocations
        ? { label: 'Show Locations', command: 'mlirPassLens.showLocations', enabled: hasLocations }
        : { label: 'Hide Locations', command: 'mlirPassLens.hideLocations', enabled: hasLocations },
      view.showsHidden
        ? { label: 'Hide Hidden Nodes', command: 'mlirPassLens.hideHiddenNodes', enabled: true }
        : {
            label: 'Show Hidden Nodes',
            command: 'mlirPassLens.showHiddenNodes',
            enabled: hasHidden,
          },
      { label: 'Unhide All', command: 'mlirPassLens.unhideAll', enabled: hasHidden },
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

  /**
   * Collapse folds what the active view doesn't show into gaps, the ones
   * opened by hand too; Show All IR unfolds them.
   */
  private setCollapsed(collapsed: boolean): Promise<void> | undefined {
    const editor = vscode.window.activeTextEditor;
    const view = this.activeView();
    if (!editor || !view) return undefined;
    return this.enqueue(view, async () => {
      view.collapsed = collapsed;
      this.saved.save(view);
      this.updateHistoryContext();
      await this.syncFolds(editor, view);
      if (collapsed) await view.folds.foldAll(editor);
      this.decorations.applyGapSummaries(editor, view.folds.closed(view.foldedGaps));
    });
  }

  /**
   * Shows a view's hidden nodes faded, or puts them away. No change to its state:
   * nothing to undo or save, and it is off again after a window reload.
   */
  showHidden(view: NavView, shows: boolean): Promise<void> {
    return this.enqueue(view, async () => {
      if (view.showsHidden === shows) return;
      view.showHidden(shows);
      this.updated.fire(view);
      this.updateHistoryContext();
      this.updateCursorContext();
      const editor = this.editorOf(view);
      if (!editor) return;
      await this.syncFolds(editor, view);
      this.decorate(editor);
    });
  }

  /** Hides or shows the locations in every view; one not in front gets its folds when it is. */
  private locationsToggled(): void {
    for (const view of this.documents.all()) {
      void this.enqueue(view, async () => {
        view.hidesLocations = this.hideLocations.enabled;
        const editor = this.editorOf(view);
        if (!editor) return;
        const cursor = new vscode.Range(editor.selection.active, editor.selection.active);
        const onScreen = editor.visibleRanges.some((r) => r.contains(cursor));
        const anchor = scrollAnchor(editor);
        if (editor === vscode.window.activeTextEditor) await this.syncFolds(editor, view);
        this.decorate(editor);
        // Alias lines that show again can push the cursor off screen, and
        // unfolding them scrolls to a cursor that was not there.
        if (onScreen)
          editor.revealRange(cursor, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        else await scrollTo(editor, anchor);
      });
    }
  }

  private updateHistoryContext(): void {
    const view = this.activeView();
    void setContext('mlirPassLens.viewHasLocations', view !== undefined && anyLocations(view));
    void setContext('mlirPassLens.irCollapsed', view?.collapsed ?? false);
    void setContext(
      'mlirPassLens.viewHasHidden',
      view !== undefined && shownHidden(view.graph, view.state).size > 0,
    );
    void setContext('mlirPassLens.hiddenShown', view?.showsHidden ?? false);
    void setContext('mlirPassLens.hasFocus', view?.state.focus !== undefined);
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
    return from ? this.documents.byNumber(from.view) : this.activeView();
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

  /**
   * Open in Graph, before the graph opens: focuses the op or value at `from`
   * (a hover link's position, else the cursor) in its navigation view, or in
   * a plain editor opens a new view focused on it, as Navigate Value does.
   * Says whether the view had a focus before; undefined if nothing is focused.
   */
  async focusForGraph(
    from?: HoverPosition,
  ): Promise<{ view: NavView; hadFocus: boolean } | undefined> {
    const view = this.viewAt(from);
    if (view) {
      const hadFocus = view.state.focus !== undefined;
      const target = this.targetIn(view, from);
      if (!target) {
        void vscode.window.showInformationMessage('Put the cursor on an SSA value or an op first.');
        return undefined;
      }
      // Already the focus: focusing it again would only drop the trace.
      const { focus } = view.state;
      const isFocus =
        focus !== undefined &&
        nodeKey(focus.node) === nodeKey(target.node) &&
        focus.value === focusOfTarget(view.graph, target).value;
      await this.fromHover(from, async () => {
        if (!isFocus) await this.runAction(view, focusAction, from);
      });
      return { view, hadFocus };
    }
    // A hover link of a view that has closed since.
    if (from || vscode.window.activeTextEditor?.document.uri.scheme === NAV_SCHEME)
      return undefined;
    const opened = await this.navigateFromEditor();
    return opened && { view: opened, hadFocus: false };
  }

  /** Navigate Value: a new view focused on the value or op under the cursor. */
  private async navigateFromEditor(): Promise<NavView | undefined> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return undefined;
    const doc = editor.document;
    const lines = doc.getText().split(/\r?\n/);
    const cursor = editor.selection.active;
    // Single-file dumps: only the dump that holds the cursor is analysed.
    const range = dumpRangeAt(lines, cursor.line);
    const cache = new GraphCache(
      lines.slice(range.start, range.end + 1).join('\n'),
      graphOptions(),
    );
    const focus = focusAt(cache.graph, cursor.line - range.start, cursor.character);
    if (!focus) {
      void vscode.window.showInformationMessage(
        'Put the cursor on an SSA value or an op line first.',
      );
      return undefined;
    }
    const label = this.sourceLabel(doc, lines, range.start);
    const view = this.createView({ uri: doc.uri, startLine: range.start, label }, cache, focus);
    await this.open(view);
    return view;
  }

  /**
   * Navigation View on a raw dump: a view of the dump at the cursor with no
   * focus yet, in the dump's place, the cursor where it was.
   */
  async openUnfocused(): Promise<NavView | undefined> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme === NAV_SCHEME) return undefined;
    const doc = editor.document;
    const lines = doc.getText().split(/\r?\n/);
    const cursor = editor.selection.active;
    const range = dumpRangeAt(lines, cursor.line);
    const cache = new GraphCache(
      lines.slice(range.start, range.end + 1).join('\n'),
      graphOptions(),
    );
    const label = this.sourceLabel(doc, lines, range.start);
    const view = this.createView({ uri: doc.uri, startLine: range.start, label }, cache, undefined);
    const rawTab = vscode.window.tabGroups.activeTabGroup.activeTab;
    await this.open(
      view,
      { line: cursor.line - range.start, character: cursor.character },
      vscode.ViewColumn.Active,
    );
    // Replaced, unless closing it would lose unsaved edits.
    if (rawTab && !doc.isDirty) await vscode.window.tabGroups.close(rawTab, true);
    return view;
  }

  /**
   * A graph shows a view that has no focus and so nothing to draw: give it all
   * of the IR. The view looks the same, so there is nothing to undo.
   */
  fillEmpty(view: NavView): Promise<void> {
    return this.run(view, () =>
      isEmpty(view.state)
        ? { state: wholeGraph(view.graph, view.state), record: false }
        : undefined,
    );
  }

  /** Raw Dump on a view: the dump it was made from, in its place, at the same line. */
  private async showRawDump(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const view = this.activeView();
    if (!view || !editor) return;
    const line = sourceAt(view.rendered, editor.selection.active.line) ?? 0;
    const position = new vscode.Position(
      line + view.source.startLine,
      editor.selection.active.character,
    );
    const viewTab = vscode.window.tabGroups.activeTabGroup.activeTab;
    await vscode.window.showTextDocument(view.source.uri, {
      viewColumn: editor.viewColumn,
      selection: new vscode.Range(position, position),
      preview: false,
    });
    if (viewTab) await vscode.window.tabGroups.close(viewTab, true);
  }

  /** Opens a view on `focus` in a new tab with its own state (Open in New View). */
  async openNewView(from: NavView, focus: Focus): Promise<void> {
    // Its own cache, so a source edit rebuilds and rebases each view once.
    const cache = new GraphCache(from.graph.structure.scanned.lines.join('\n'), {
      memory: from.graph.memory,
    });
    await this.open(
      this.createView(from.source, cache, rebaseFocus(from.graph, cache.graph, focus)),
    );
  }

  /**
   * Opens a view of another dump (the next or previous pass's) in place of
   * `from`, focused on what its focus became, with as many levels shown each way;
   * a whole graph stays whole.
   */
  async openFollowed(
    from: NavView,
    source: NavSource,
    cache: GraphCache,
    match: Pick<FocusMatch, 'focus' | 'group'> | undefined,
    levels: { producers: number; consumers: number },
  ): Promise<NavView> {
    const view = this.createView(source, cache, match?.focus);
    let state: NavState = { ...view.state, group: match?.group ?? new Map() };
    // The first level each way is shown already.
    if (from.state.whole) state = wholeGraph(cache.graph, state);
    else
      for (const way of ['producers', 'consumers'] as const)
        if (state.focus && levels[way] > 1)
          state = expandLevels(cache.graph, state, state.focus.node, way, levels[way]);
    view.setState(state);
    view.collapsed = from.collapsed;
    const fromTab = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .find(
        (t) =>
          t.input instanceof vscode.TabInputText && t.input.uri.toString() === from.uri.toString(),
      );
    // Where the old view is: a step from its graph finds the graph's group active.
    await this.open(view, undefined, fromTab?.group.viewColumn ?? vscode.ViewColumn.Active);
    this.replaced.fire({ from, to: view });
    if (fromTab) await vscode.window.tabGroups.close(fromTab, true);
    return view;
  }

  private createView(source: NavSource, cache: GraphCache, focus: Focus | undefined): NavView {
    const focusName = focus
      ? (focus.value?.name ?? nodeLabel(cache.graph, focus.node))
      : 'Navigation';
    const title = `${focusName} · ${source.label}`.replace(/[/\\]/g, '_');
    // A .mlir path lets the MLIR language extension highlight the view.
    const name = title.endsWith('.mlir') ? title : `${title}.mlir`;
    const uri = vscode.Uri.from({
      scheme: NAV_SCHEME,
      path: `/${this.saved.nextNumber()}/${name}`,
    });
    return this.makeView(uri, source, cache, initialState(cache.graph, focus));
  }

  private makeView(uri: vscode.Uri, source: NavSource, cache: GraphCache, state: NavState) {
    const folds = new GapFolds((task) => this.enqueue(view, task));
    const view: NavView = new NavView(uri, source, cache, state, folds);
    view.hidesLocations = this.hideLocations.enabled;
    return view;
  }

  /**
   * The view of a navigation document. One open before the window reloaded is
   * made again from its source and its saved state, when its tab or its graph
   * first shows; undefined if it is closed, or its dump is no longer loaded.
   */
  viewFor(uri: vscode.Uri): Promise<NavView | undefined> {
    const key = uri.toString();
    const view = this.documents.get(uri);
    if (view) return Promise.resolve(view);
    let restoring = this.restoring.get(key);
    if (!restoring) {
      restoring = this.restoreView(uri).finally(() => this.restoring.delete(key));
      this.restoring.set(key, restoring);
    }
    return restoring;
  }

  private async restoreView(uri: vscode.Uri): Promise<NavView | undefined> {
    const saved = this.saved.get(uri);
    if (!saved) return undefined;
    const source = vscode.Uri.parse(saved.source);
    let text: string;
    try {
      if (source.scheme === DUMP_SCHEME && !(await restoredSource(this.session, source)))
        return undefined;
      text = (await vscode.workspace.openTextDocument(source)).getText();
    } catch {
      // The file is gone: the tab says the view is closed.
      return undefined;
    }
    const lines = text.split(/\r?\n/);
    const range = dumpRangeAt(lines, Math.min(saved.startLine, lines.length - 1));
    const cache = new GraphCache(lines.slice(range.start, range.end + 1).join('\n'), {
      memory: saved.memory,
    });
    const view = this.makeView(
      uri,
      { uri: source, startLine: range.start, label: saved.label },
      cache,
      // Without its focus (the file changed meanwhile), a view with none.
      loadState(cache.graph, saved.state) ?? initialState(cache.graph, undefined),
    );
    view.collapsed = saved.collapsed;
    view.folds.expectRestored(view.foldedGaps);
    this.documents.add(view);
    return view;
  }

  /** The document a view was made from, also of a view not made again yet after a window reload. */
  sourceOf(uri: vscode.Uri): vscode.Uri | undefined {
    const view = this.documents.get(uri);
    if (view) return view.source.uri;
    const saved = this.saved.get(uri);
    return saved && vscode.Uri.parse(saved.source);
  }

  /** Forgets the views no tab or document shows any more, the ones not made again yet too. */
  private dropClosed(): void {
    const shown = new Set([
      ...vscode.workspace.textDocuments.map((d) => d.uri.toString()),
      ...vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .flatMap((t) => (t.input instanceof vscode.TabInputText ? [t.input.uri.toString()] : [])),
      ...[...this.opening].map((view) => view.uri.toString()),
    ]);
    for (const view of this.documents.all()) {
      if (shown.has(view.uri.toString())) continue;
      view.folds.dispose();
      this.documents.remove(view.uri);
    }
    this.saved.retain((uri) => shown.has(uri));
  }

  /**
   * Shows a new view: in `column` if it takes an editor's place there, else
   * beside the active editor if the setting says so. Its cursor is at `cursor`
   * (a dump line), else on the focus.
   */
  private async open(
    view: NavView,
    cursor?: { line: number; character: number },
    column?: vscode.ViewColumn,
  ): Promise<void> {
    this.documents.add(view);
    this.saved.save(view);
    const beside = readSetting('navigation.openBeside', false);
    this.opening.add(view);
    let editor: vscode.TextEditor;
    try {
      const doc = await vscode.workspace.openTextDocument(view.uri);
      editor = await vscode.window.showTextDocument(doc, {
        viewColumn: column ?? (beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active),
        preview: false,
      });
    } finally {
      this.opening.delete(view);
    }
    this.decorate(editor);
    this.updateStatus();
    this.updateHistoryContext();
    await this.syncFolds(editor, view);
    // On the focus, not where making the folds left it (the end of a long
    // line), where the next reveal would scroll the view sideways.
    const focus = view.state.focus;
    if (cursor) placeCursor(editor, view, cursor.line, cursor.character);
    else if (focus) placeCursor(editor, view, nodeLine(focus.node), focus.value?.span.start ?? 0);
  }

  /**
   * Runs a graph action on one of a view's nodes (by node key), as a hover
   * link on the node's line would. A node the view no longer shows is ignored.
   */
  async nodeCommand(view: NavView, key: string, command: NodeCommand): Promise<void> {
    // A hidden node is not among the shown ones it would be looked for in.
    if (command.kind === 'unhide') {
      return this.run(view, () => {
        const node = view.state.hidden.get(key);
        return node && { state: unhideNodes(view.state, [node]) };
      });
    }
    const from = this.positionOf(view, key);
    if (!from) return;
    switch (command.kind) {
      case 'toggle':
        return this.runAction(
          view,
          (v, t) => toggleWay(v.graph, v.state, t.node, command.way),
          from,
        );
      case 'levels': {
        const levels = command.levels === 'custom' ? await askLevels(command.way) : command.levels;
        if (levels === undefined) return;
        return this.runAction(
          view,
          (v, t) => showLevels(v.graph, v.state, t.node, command.way, levels),
          from,
        );
      }
      case 'traceToFocus':
        return this.traceToFocus(from);
      case 'clearTrace':
        return this.run(view, () => ({ state: clearTrace(view.state) }));
      case 'collapseSubRegions':
        return this.runAction(
          view,
          (v, t) => collapseRegions(v.graph, v.state, 'one', t.node),
          from,
        );
      case 'collapseAllSubRegions':
        return this.runAction(
          view,
          (v, t) => collapseRegions(v.graph, v.state, 'all', t.node),
          from,
        );
      case 'expandSubRegions':
        return this.runAction(view, (v, t) => expandRegions(v.graph, v.state, 'one', t.node), from);
      case 'expandAllSubRegions':
        return this.runAction(view, (v, t) => expandRegions(v.graph, v.state, 'all', t.node), from);
      case 'pin':
        return this.runAction(view, (v, t) => pinNode(v.graph, v.state, t), from);
      case 'unpin':
        return this.runAction(view, (v, t) => unpinNode(v.state, t), from);
      case 'addTag':
      case 'editTags': {
        const node = visibleNodes(view.graph, view.state).get(key);
        if (!node) return;
        const label = nodeLabel(view.graph, node);
        // What the node has now, to edit; the change itself reads the state it applies to.
        const current = view.state.tags.get(key)?.tags ?? [];
        const editing = command.kind === 'editTags';
        const tags = await askTags(label, editing ? current : undefined);
        if (tags === undefined) return;
        return this.runAction(
          view,
          (v, t) => (editing ? setTags(v.state, t.node, tags) : addTags(v.state, t.node, tags)),
          from,
        );
      }
      default:
        return this.runAction(view, actions[command.kind]!, from);
    }
  }

  /**
   * Runs an action on several of a view's nodes (by node key) as one change, so
   * one undo takes it back. Nodes the view no longer shows are ignored.
   */
  nodesCommand(view: NavView, keys: readonly string[], action: NodesAction): Promise<void> {
    return this.run(view, () => {
      const shown = visibleNodes(view.graph, view.state);
      const nodes = keys.flatMap((key) => shown.get(key) ?? []);
      return { state: nodesActions[action](view, nodes) };
    });
  }

  /** Runs an action on a view as a whole, from its graph's menus. */
  viewCommand(view: NavView, action: ViewAction): Promise<void> {
    if (action === 'showHiddenNodes' || action === 'hideHiddenNodes')
      return this.showHidden(view, action === 'showHiddenNodes');
    return this.run(view, () => ({ state: viewActions[action](view) }));
  }

  /**
   * Where a shown node's line is in the view, at a column that targets the
   * node itself: its first value's name, else the op's name.
   */
  private positionOf(view: NavView, key: string): HoverPosition | undefined {
    const node = visibleNodes(view.graph, view.state).get(key);
    const line = node && shownDocLine(view.rendered, nodeLine(node));
    if (!node || line === undefined) return undefined;
    const value = definedValues(view.graph, node)[0];
    const character =
      value?.span.start ??
      (node.kind === 'op'
        ? Math.max(
            0,
            view.graph.structure.scanned.clean[node.op.startLine]?.indexOf(node.op.name) ?? 0,
          )
        : 0);
    return { view: viewNumber(view.uri), line, character };
  }

  /**
   * Brings a view's folds up to date after a change made from its graph.
   * Folding works only in the active editor, so a view shown in a tab group
   * is activated for it; the caller gives the keyboard back. Resolves to
   * whether it took the keyboard.
   */
  async catchUp(view: NavView): Promise<boolean> {
    let activated = false;
    await this.enqueue(view, async () => {
      const shown = this.editorOf(view);
      if (!shown || shown === vscode.window.activeTextEditor) return;
      activated = true;
      const editor = await vscode.window.showTextDocument(view.uri, {
        viewColumn: shown.viewColumn,
        preview: false,
      });
      await this.activated(editor, view);
    });
    return activated;
  }

  /** The editor showing a view, if one is visible. */
  private editorOf(view: NavView): vscode.TextEditor | undefined {
    return vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === view.uri.toString(),
    );
  }

  /**
   * Puts a view's cursor on one of its nodes (by node key) and reveals it,
   * showing the view first if it is behind another tab. A node the view no
   * longer shows is ignored.
   */
  revealNode(view: NavView, key: string): Promise<void> {
    return this.enqueue(view, async () => {
      const node = view.shownNode(key);
      if (!node) return;
      const group = vscode.window.tabGroups.all.find((g) =>
        g.tabs.some(
          (t) =>
            t.input instanceof vscode.TabInputText &&
            t.input.uri.toString() === view.uri.toString(),
        ),
      );
      const editor = await vscode.window.showTextDocument(view.uri, {
        viewColumn: group?.viewColumn,
        preview: false,
      });
      placeCursor(
        editor,
        view,
        nodeLine(node),
        definedValues(view.graph, node)[0]?.span.start ?? 0,
      );
    });
  }

  /**
   * Runs a change on a view after the ones before it. `compute` reads the
   * view's state and graph only when its turn comes, so rapid commands and
   * source edits never build on a state that is about to be replaced. User
   * changes are recorded for undo; `cursorTo` puts the cursor
   * on a source line afterwards. A change that keeps the state is dropped.
   */
  run(view: NavView, compute: () => Change | undefined): Promise<void> {
    return this.enqueue(view, async () => {
      const change = compute();
      if (!change || sameState(change.state, view.state)) return;
      // An undo, or a state on a new graph, is taken as it is.
      const state =
        (change.record ?? true) ? pinsAlone(view.graph, view.state, change.state) : change.state;
      await this.applyUpdate(view, { ...change, state });
    });
  }

  /** Runs a task on a view after the ones before it; a failed task never blocks later ones. */
  private enqueue(view: NavView, task: () => Promise<void>): Promise<void> {
    const next = (this.pending.get(view) ?? Promise.resolve())
      .then(task)
      .catch((error: unknown) => {
        void vscode.window.showErrorMessage(`Navigation view update failed: ${errorText(error)}`);
      });
    this.pending.set(view, next);
    return next;
  }

  /**
   * Applies a state to a view. The text stays the same (the whole dump), so
   * only the folds change; after a source edit the new text re-renders the
   * document.
   */
  private async applyUpdate(view: NavView, change: Change): Promise<void> {
    const { state, ...options } = change;
    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === view.uri.toString(),
    );
    const cursorLine = editor && sourceAt(view.rendered, editor.selection.active.line);
    const cursorColumn = editor?.selection.active.character ?? 0;
    if (options.record ?? true) view.history.record(view.state, cursorLine);
    const before = view.state;
    const textChanged = view.setState(state);
    this.saved.save(view);
    // Before the editor catches up: that may wait for the view's tab, the graph needn't.
    this.updated.fire(view);
    // A new text is a new graph (a source edit): the old state doesn't compare.
    const flashed = textChanged ? new Set<string>() : flashNodes(view.graph, before, state);
    this.updateHistoryContext();
    this.updateStatus();
    this.updateCursorContext();
    if (textChanged) {
      // Fold ranges belong to the old text: drop them before it changes. That
      // needs the active editor; a view shown elsewhere keeps its old text and
      // folds until it is activated.
      if (editor && editor !== vscode.window.activeTextEditor) {
        view.refreshPending = true;
        return;
      }
      if (editor) await view.folds.clear(editor);
      else view.folds.invalidate();
      this.documents.refresh(view);
    }
    if (!editor) {
      view.folds.invalidate();
      return;
    }
    if (textChanged) await waitForContent(editor.document, view);
    await this.syncFolds(editor, view);
    if (options.cursorTo !== undefined) {
      // Back on the op the change was about if it's still visible, else on the focus.
      const { focus } = view.state;
      if (!placeCursor(editor, view, options.cursorTo) && focus) {
        placeCursor(editor, view, nodeLine(focus.node));
      }
    } else if (cursorLine !== undefined) {
      placeCursor(editor, view, cursorLine, cursorColumn);
    }
    this.decorate(editor);
    const lines = [...view.lines.nodeLines]
      .filter(([, node]) => flashed.has(nodeKey(node)))
      .flatMap(([line]) => view.rendered.docLineOf.get(line) ?? []);
    this.flash.show(editor, lines);
  }

  /**
   * A view's editor became active: apply a text change that waited for it
   * (folds can only be rebuilt in the active editor), then bring the folds
   * in line.
   */
  private async activated(editor: vscode.TextEditor, view: NavView): Promise<void> {
    if (view.refreshPending) {
      // Same order as a refresh of the active view: drop the old ranges before
      // the text swap, or VS Code maps them onto the new text and they clash.
      view.refreshPending = false;
      await view.folds.clear(editor);
      this.documents.refresh(view);
      await waitForContent(editor.document, view);
      this.decorate(editor);
    }
    // Cheap when nothing changed: it only folds gaps the editor doesn't have yet.
    await this.syncFolds(editor, view);
    view.folds.resume(editor);
  }

  /** Brings the editor's folds in line with the rendered gaps; fold commands need the active editor. */
  private async syncFolds(editor: vscode.TextEditor, view: NavView): Promise<void> {
    if (editor !== vscode.window.activeTextEditor || !view.shows(editor.document)) {
      view.folds.invalidate();
      return;
    }
    await view.folds.sync(editor, view.foldedGaps);
  }

  private decorate(editor: vscode.TextEditor): void {
    const view = this.viewOf(editor);
    if (view?.shows(editor.document)) {
      const gaps = view.folds.closed(view.foldedGaps);
      this.decorations.apply(editor, view.styles, gaps, view.baseStyles);
      this.decorations.hideLocations(editor, view.hidesLocations ? view.locations : undefined);
      this.argumentHints.refresh();
    }
  }

  /** The lines on screen changed: a gap folded or unfolded by hand gains or loses its summary. */
  private foldsSeen(editor: vscode.TextEditor): void {
    const view = this.viewOf(editor);
    if (view?.shows(editor.document) && view.folds.observe(editor)) {
      this.decorations.applyGapSummaries(editor, view.folds.closed(view.foldedGaps));
    }
  }

  private viewOf(editor: vscode.TextEditor): NavView | undefined {
    return editor.document.uri.scheme === NAV_SCHEME
      ? this.documents.get(editor.document.uri)
      : undefined;
  }

  /**
   * A source document changed: rebuild the graph of views on it and carry
   * their state over. If the focus is gone, keep the last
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

  /** The pass argument of the dump, or the file name (the tab title). */
  private sourceLabel(doc: vscode.TextDocument, lines: readonly string[], start: number): string {
    if (doc.uri.scheme === DUMP_SCHEME) {
      const found = dumpOfUri(this.session, doc.uri);
      if (found) return found.dump.header.passArg;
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

function anyLocations(view: NavView): boolean {
  const { spans, aliasLines } = view.locations;
  return spans.length > 0 || aliasLines.size > 0;
}

/** Resolves once the document shows the view's current rendering (or after a short timeout). */
function waitForContent(doc: vscode.TextDocument, view: NavView): Promise<void> {
  if (view.shows(doc)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === doc && view.shows(doc)) done();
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
  // While all IR shows, a line in a gap is on screen too.
  const doc = view.collapsed
    ? shownDocLine(view.rendered, source)
    : view.rendered.docLineOf.get(source);
  if (doc === undefined) return false;
  const position = new vscode.Position(doc, character);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
  return true;
}

/** The context keys of right-click entries that apply to the cursor. */
const CURSOR_KEYS = [
  'expandProducers',
  'expandOperand',
  'expandConsumers',
  'collapseProducers',
  'collapseOperand',
  'collapseConsumers',
  'notFocus',
  'openRegion',
  'closeRegion',
] as const satisfies readonly (keyof ApplicableActions)[];
