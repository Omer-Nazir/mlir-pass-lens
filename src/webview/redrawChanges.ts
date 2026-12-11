import type { Layout, PlacedEdge, Point } from './layout';
import type { View } from './viewport';

/** What a redraw changed: where kept nodes start from, and which nodes and edges are new. */
export interface Changes {
  /** Kept nodes whose place on screen changed: their new layout's coordinates before the move. */
  moved: Map<string, Point>;
  added: Set<string>;
  addedEdges: Set<number>;
}

const edgeKey = (e: PlacedEdge) => `${e.source}>${e.target}>${e.kind}>${e.value}`;

/**
 * Compares two drawings by where their nodes sit on screen: `before` and
 * `after` are the views each was shown with. A node is moved when its
 * screen position changed by more than half a pixel.
 */
export function changes(previous: Layout, before: View, next: Layout, after: View): Changes {
  const moved = new Map<string, Point>();
  const added = new Set<string>();
  for (const [id, box] of next.boxes) {
    const old = previous.boxes.get(id);
    if (!old) {
      added.add(id);
      continue;
    }
    // The old screen position, in the new drawing's coordinates.
    const start = {
      x: (old.x * before.scale + before.x - after.x) / after.scale,
      y: (old.y * before.scale + before.y - after.y) / after.scale,
    };
    if (Math.hypot(start.x - box.x, start.y - box.y) * after.scale > 0.5) moved.set(id, start);
  }
  const kept = new Set(previous.edges.map(edgeKey));
  const addedEdges = new Set<number>();
  next.edges.forEach((e, i) => {
    if (!kept.has(edgeKey(e))) addedEdges.add(i);
  });
  return { moved, added, addedEdges };
}
