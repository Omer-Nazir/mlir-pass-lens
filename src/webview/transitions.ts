import type { Layout } from './layout';
import type { Changes } from './redrawChanges';

/** Long enough to follow a node with the eye, short enough not to wait for. */
const DURATION = 250;
/** Measured: about 50 frames a second at 1,000 nodes, about 11 at 3,000. */
const MAX_ANIMATED_NODES = 1000;

/**
 * Glides moved nodes from their old place and fades new ones in. Edges are
 * drawn for the new places only: while nodes move they fade in after them.
 * The empty last frame is the element's own opacity, less for one off a trace.
 */
export function animate(layer: SVGGElement, layout: Layout, change: Changes): void {
  if (layout.boxes.size > MAX_ANIMATED_NODES) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const timing = { duration: DURATION, easing: 'ease-out' };
  // Sections move with their box: their own boxes are in the layout too.
  for (const element of layer.querySelectorAll<SVGGElement>('.node, .section')) {
    const id = element.dataset['id'] ?? element.dataset['section'];
    const box = id === undefined ? undefined : layout.boxes.get(id);
    if (id === undefined || !box) continue;
    const start = change.moved.get(id);
    if (start) {
      // A CSS transform overrides the node's transform attribute while it runs.
      element.animate(
        [
          { transform: `translate(${start.x}px, ${start.y}px)` },
          { transform: `translate(${box.x}px, ${box.y}px)` },
        ],
        timing,
      );
    } else if (change.added.has(id)) {
      element.animate([{ opacity: 0 }, {}], timing);
    }
  }
  const edges = layer.querySelectorAll<SVGElement>('.edge, .junction, .junction-name, .detour');
  if (change.moved.size > 0) {
    // Hidden until the nodes are nearly in place.
    const late = [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, {}];
    for (const edge of edges) edge.animate(late, timing);
    return;
  }
  edges.forEach((edge) => {
    // A line several edges share is new when all of them are.
    const indices = (edge.dataset['index'] ?? edge.dataset['edges'] ?? '').split(' ').map(Number);
    if (indices.every((i) => change.addedEdges.has(i))) edge.animate([{ opacity: 0 }, {}], timing);
  });
}
