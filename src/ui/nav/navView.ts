import type * as vscode from 'vscode';
import { type NavState, visibleNodes } from '../../core/nav/navState';
import { nodeLines } from '../../core/nav/nodeLines';
import { type RenderedView, renderView } from '../../core/nav/render';
import type { GraphCache } from '../../core/ssa/graphCache';

/** Where a view's IR comes from: one dump of a source document. */
export interface NavSource {
  uri: vscode.Uri;
  /** First line of the dump in the source document; graph lines are relative to it. */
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
    this.state = state;
    this.rendered = this.render();
  }

  private render(): RenderedView {
    const visible = new Set<number>();
    for (const node of visibleNodes(this.graph, this.state).values()) {
      for (const line of nodeLines(node)) visible.add(line);
    }
    return renderView(this.graph.structure.scanned.lines, visible, this.state.remaining);
  }
}
