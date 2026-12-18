import type * as vscode from 'vscode';
import { emphasisOf } from '../../core/nav/emphasis';
import { shownHidden } from '../../core/nav/hiddenNodes';
import { History } from '../../core/nav/history';
import { type LineStyles, lineStyles } from '../../core/nav/lineStyles';
import { type NavState, visibleNodes } from '../../core/nav/navState';
import {
  type Gap,
  gapsWithoutAliases,
  type LocationText,
  locationText,
  type RenderedView,
} from '../../core/nav/render';
import { keptSelection } from '../../core/nav/selectedNodes';
import type { Selection } from '../../core/nav/selection';
import { layoutView, type ViewLines } from '../../core/nav/viewLines';
import { type Node, nodeKey } from '../../core/nav/dataflow';
import type { SsaGraph } from '../../core/ssa/graph';
import type { GraphCache } from '../../core/ssa/graphCache';
import type { GapFolds } from './gapFolds';

/** Where a view's IR comes from: one dump of a source document. */
export interface NavSource {
  uri: vscode.Uri;
  /** First line of the dump in the source document; graph lines are relative to it. Follows source edits. */
  startLine: number;
  /** Pass argument or file name, for the tab title. */
  label: string;
}

/**
 * One navigation view: its source, the graph built once from it,
 * the state, and the document rendered from them.
 */
export class NavView {
  rendered: RenderedView;
  readonly history = new History<NavState>();
  /**
   * The editor document version known to hold `rendered.text`: compared
   * instead of the whole text, which VS Code rebuilds on every getText().
   */
  private shownVersion: number | undefined;
  /** The focus vanished from the source: the view keeps its last good state and stops following edits. */
  detached = false;
  /** A text change waits for this view's editor to become active (see Navigation.activated). */
  refreshPending = false;
  /** Lines the view doesn't show are folded into gaps; otherwise all IR shows, as when it opens. */
  collapsed = false;
  /** Location text is hidden: `loc(...)` by decorations, `#loc` alias lines by folds. */
  hidesLocations = false;
  /** Hidden nodes next to what the view shows are shown faded. Not saved: off after a window reload. */
  private showingHidden = false;
  /** The op the colours are about, here and in the graph; none: the focus, with all its producers and consumers. */
  private selected: Selection | undefined;

  constructor(
    readonly uri: vscode.Uri,
    readonly source: NavSource,
    readonly cache: GraphCache,
    public state: NavState,
    readonly folds: GapFolds,
  ) {
    this.rendered = this.render();
  }

  get graph() {
    return this.cache.graph;
  }

  /** Applies a state; returns whether the document text changed (only switching modes does). */
  setState(state: NavState): boolean {
    const text = this.rendered.text;
    // After a source edit the graph is a new one, where node keys mean other nodes.
    this.selected =
      this.graph === this.renderedGraph
        ? keptSelection(this.graph, this.state, state, this.selected)
        : undefined;
    this.state = state;
    this.rendered = this.render();
    const changed = this.rendered.text !== text;
    if (changed) this.shownVersion = undefined;
    return changed;
  }

  get showsHidden(): boolean {
    return this.showingHidden;
  }

  /** Shows the hidden nodes faded, or puts them away. The text stays; only folds and colours change. */
  showHidden(shows: boolean): void {
    this.showingHidden = shows;
    this.rendered = this.render();
  }

  /** A node the view shows, by node key: one of its nodes, or a hidden one it shows faded. */
  shownNode(key: string): Node | undefined {
    return (
      visibleNodes(this.graph, this.state).get(key) ??
      (this.showingHidden ? shownHidden(this.graph, this.state).get(key) : undefined)
    );
  }

  get selection(): Selection | undefined {
    return this.selected;
  }

  /** Probes a node; the focus with everything is no probe. Changes only the colours. */
  select(selection: Selection | undefined): void {
    const { focus } = this.state;
    const isDefault =
      selection?.id === undefined ||
      (!selection.direct && focus !== undefined && selection.id === nodeKey(focus.node));
    this.selected = isDefault ? undefined : selection;
    this.restyle();
  }

  /** Whether the editor's document shows the current rendering. */
  shows(doc: { version: number; getText(): string }): boolean {
    if (this.shownVersion === doc.version) return true;
    if (doc.getText() !== this.rendered.text) return false;
    this.shownVersion = doc.version;
    return true;
  }

  /** The gaps to fold: while all IR shows, only location aliases that are hidden. */
  get foldedGaps(): readonly Gap[] {
    if (this.hidesLocations)
      return gapsWithoutAliases(this.rendered, this.locations, this.collapsed);
    return this.collapsed ? this.rendered.gaps : [];
  }

  get locations(): LocationText {
    return locationText(this.graph.structure.scanned.lines);
  }

  /** Why each line is shown; read by decorations and hovers. */
  lines!: ViewLines;
  styles!: LineStyles;
  /** The styles without a selection or a trace's fading. */
  baseStyles!: LineStyles;
  private renderedGraph!: SsaGraph;

  private render(): RenderedView {
    const hidden = this.showingHidden ? shownHidden(this.graph, this.state) : undefined;
    const { lines, rendered } = layoutView(this.graph, this.state, hidden);
    this.lines = lines;
    this.renderedGraph = this.graph;
    this.baseStyles = lineStyles(this.graph, this.state, lines, rendered);
    this.restyle(rendered);
    return rendered;
  }

  private restyle(rendered = this.rendered): void {
    const emphasis = emphasisOf(this.graph, this.state, this.selected);
    this.styles = emphasis
      ? lineStyles(this.graph, this.state, this.lines, rendered, emphasis)
      : this.baseStyles;
  }
}
