import { FOCUS_FOREGROUND, nodeColors, type ThemeKind } from './nodeColors';
import type { Neighbourhood } from '../core/nav/selection';

/**
 * Colours a drawn graph by the selection: the selected node, the nodes it
 * marks, and the selected node's edges; every other node and edge in the
 * editor's colours. The focus is outlined in its own colour throughout.
 */
export function paint(layer: SVGGElement, hood: Neighbourhood, theme: ThemeKind): void {
  for (const node of layer.querySelectorAll<SVGGElement>('.node')) {
    const id = node.dataset['id'] ?? '';
    const mark = hood.marks.get(id);
    const isFocus = id === hood.focus;
    const colors = nodeColors(mark, theme);
    const { background } = colors;
    const foreground = isFocus ? FOCUS_FOREGROUND : colors.foreground;
    node.classList.toggle('selected', mark?.role === 'selected');
    const tint = node.querySelector<SVGRectElement>('.tint');
    tint?.style.setProperty('fill', background);
    tint?.style.setProperty('stroke', foreground);
    node.querySelector<SVGPathElement>('.chevron')?.style.setProperty('stroke', foreground);
    // An argument named in its region's strip shows its colour in its name.
    const name = node.querySelector<SVGTextElement>('.arg-name');
    if (name) {
      if (mark || isFocus) name.style.setProperty('fill', foreground);
      else name.style.removeProperty('fill');
    }
  }
  // A section's header shows its box's colour, as the box's own header does.
  for (const section of layer.querySelectorAll<SVGGElement>('.section')) {
    const { background } = nodeColors(hood.marks.get(section.dataset['owner'] ?? ''), theme);
    section.querySelector<SVGRectElement>('.tint')?.style.setProperty('fill', background);
  }
  // A junction and its value's name light up with any of its edges.
  for (const part of layer.querySelectorAll<SVGElement>('.junction, .junction-name')) {
    const indices = (part.dataset['edges'] ?? '').split(' ').map(Number);
    part.classList.toggle(
      'linked',
      indices.some((i) => hood.edges.has(i)),
    );
  }
  for (const edge of layer.querySelectorAll<SVGPathElement>('.edge')) {
    const linked = hood.edges.has(Number(edge.dataset['index']));
    edge.classList.toggle('linked', linked);
    // A line running on through a strip has no arrowhead there.
    if (edge.dataset['through'] === undefined)
      edge.setAttribute('marker-end', linked ? 'url(#arrow-linked)' : 'url(#arrow)');
  }
}
