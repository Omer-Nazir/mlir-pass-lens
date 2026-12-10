import type * as vscode from 'vscode';
import { History } from '../../core/nav/history';
import { type LineStyles, lineStyles } from '../../core/nav/lineStyles';
import type { NavState } from '../../core/nav/navState';
import type { RenderedView } from '../../core/nav/render';
import { layoutView, type ViewLines } from '../../core/nav/viewLines';
import type { GraphCache } from '../../core/ssa/graphCache';

/** Where a view's IR comes from: one dump of a source document. */
export interface NavSource {
  uri: vscode.Uri;
  /** First line of the dump in the source document; graph lines are relative to it. Follows source edits. */
  startLine: number;
  /** Pass argument or file name, for the tab title. */
  label: string;
}

/**
 * One navigation view (SPEC §5): its source, the graph built once from it,
 * the state, and the document rendered from them.
 */
export class NavView {
  rendered: RenderedView;
  readonly history = new History<NavState>();
  /** The focus vanished from the source: the view keeps its last good state and stops following edits. */
  detached = false;
  /**
   * Fold ranges this view created in its editor, by gap key. `empty`: the
   * editor has none yet (just opened, or cleared). `unknown`: they may not
   * match the rendered gaps; synced (cleared and rebuilt) when it is active.
   */
  folded: Set<string> | 'empty' | 'unknown' = 'empty';
  /**
   * The editor document version known to hold `rendered.text`: compared
   * instead of the whole text, which VS Code rebuilds on every getText().
   */
  shownVersion: number | undefined;
  /** Fold ranges of gaps that went away: unfolded, removed when the view is idle. */
  readonly staleFolds = new Set<string>();
  cleanupTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly uri: vscode.Uri,
    readonly source: NavSource,
    readonly cache: GraphCache,
    public state: NavState,
  ) {
    this.rendered = this.render();
  }

  get graph() {
    return this.cache.graph;
  }

  setState(state: NavState): void {
    const text = this.rendered.text;
    this.state = state;
    this.rendered = this.render();
    if (this.rendered.text !== text) this.shownVersion = undefined;
  }

  /** Whether the editor's document shows the current rendering. */
  shows(doc: { version: number; getText(): string }): boolean {
    if (this.shownVersion === doc.version) return true;
    if (doc.getText() !== this.rendered.text) return false;
    this.shownVersion = doc.version;
    return true;
  }

  /** Why each line is shown; read by decorations and hovers. */
  lines!: ViewLines;
  styles!: LineStyles;

  private render(): RenderedView {
    const { lines, rendered } = layoutView(this.graph, this.state);
    this.lines = lines;
    this.styles = lineStyles(this.graph, this.state, lines, rendered);
    return rendered;
  }
}
