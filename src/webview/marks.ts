import type { GraphNode } from '../core/graph/graphModel';

/**
 * What a left click is for: with Ctrl it marks a node. On macOS that is Cmd, as
 * Ctrl+click opens the menu there.
 */
export function clickKind(
  e: { ctrlKey: boolean; metaKey: boolean },
  mac: boolean,
): 'plain' | 'mark' | 'menu' {
  if (mac && e.ctrlKey) return 'menu';
  return (mac ? e.metaKey : e.ctrlKey) ? 'mark' : 'plain';
}

type Marked = Pick<GraphNode, 'id' | 'line' | 'summary'>;

/** The nodes marked for an action on all of them. Only the page knows them: they are no part of the view. */
export class Marks {
  private readonly nodes = new Map<string, Marked>();

  has(id: string): boolean {
    return this.nodes.has(id);
  }

  toggle(node: Marked): void {
    if (!this.nodes.delete(node.id)) this.nodes.set(node.id, node);
  }

  clear(): void {
    this.nodes.clear();
  }

  /** The marked ones of some nodes, in their order. */
  among<T extends Marked>(nodes: readonly T[]): T[] {
    return nodes.filter((n) => this.has(n.id));
  }

  /**
   * A new drawing: a node no longer in it loses its mark for good, so an action
   * never changes what isn't on screen. After a source edit an id can mean
   * another node, whose text or line differs.
   */
  keep(drawn: readonly Marked[]): void {
    const kept = this.among(drawn).filter((n) => {
      const marked = this.nodes.get(n.id);
      return marked?.summary === n.summary && marked.line === n.line;
    });
    this.nodes.clear();
    for (const node of kept) this.nodes.set(node.id, node);
  }
}
