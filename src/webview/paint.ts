import { FOCUS_FOREGROUND, nodeColors, type ThemeKind } from './nodeColors';
import type { Neighbourhood } from '../core/nav/selection';
import { arrowOf, CHANGE_OUT_ARROW } from './scene';

/**
 * Colours a drawn graph by the selection: the selected node, the nodes it
 * marks, and the selected node's edges; every other node and edge in the
 * editor's colours. The focus is outlined in its own colour throughout.
 * While the colours are about a trace, everything off it is faded; `hidden`
 * nodes, and their lines, always are.
 */
export function paint(
  layer: SVGGElement,
  hood: Neighbourhood,
  theme: ThemeKind,
  hidden: ReadonlySet<string> = new Set(),
): void {
  const off = (id: string | undefined): boolean =>
    hidden.has(id ?? '') || (hood.path !== undefined && !hood.path.has(id ?? ''));
  for (const node of layer.querySelectorAll<SVGGElement>('.node')) {
    const id = node.dataset['id'] ?? '';
    node.classList.toggle('faded', off(id));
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
    // A tick between an op's groups is part of its border.
    for (const tick of node.querySelectorAll<SVGPathElement>('.cell-tick'))
      tick.style.setProperty('stroke', foreground);
    // An argument named in its region's strip shows its colour in its name.
    const name = node.querySelector<SVGTextElement>('.arg-name');
    if (name) {
      if (mark || isFocus) name.style.setProperty('fill', foreground);
      else name.style.removeProperty('fill');
    }
  }
  // A loop's start, step or end shows the colour of the value it is set to.
  for (const bound of layer.querySelectorAll<SVGGElement>('.bound')) {
    const id = bound.dataset['node'] ?? '';
    const mark = hood.marks.get(id);
    const name = bound.querySelector<SVGTextElement>('.junction-name');
    if (id === hood.focus) name?.style.setProperty('fill', FOCUS_FOREGROUND);
    else if (mark) name?.style.setProperty('fill', nodeColors(mark, theme).foreground);
    else name?.style.removeProperty('fill');
  }
  // A section's header shows its box's colour, as the box's own header does.
  for (const section of layer.querySelectorAll<SVGGElement>('.section')) {
    const owner = section.dataset['owner'];
    section.classList.toggle('faded', off(owner));
    const { background } = nodeColors(hood.marks.get(owner ?? ''), theme);
    section.querySelector<SVGRectElement>('.tint')?.style.setProperty('fill', background);
  }
  const fadedEdges = new Set<number>();
  for (const edge of layer.querySelectorAll<SVGPathElement>('.edge[data-index]')) {
    const faded = off(edge.dataset['source']) || off(edge.dataset['target']);
    if (faded) fadedEdges.add(Number(edge.dataset['index']));
    edge.classList.toggle('faded', faded);
  }
  // What edges share lights up with any of them, and fades with all: a junction, its value's
  // name, the line down to it.
  for (const part of layer.querySelectorAll<SVGElement>('[data-edges]')) {
    const indices = (part.dataset['edges'] ?? '').split(' ').map(Number);
    part.classList.toggle(
      'linked',
      indices.some((i) => hood.edges.has(i) && !fadedEdges.has(i)),
    );
    part.classList.toggle(
      'faded',
      indices.every((i) => fadedEdges.has(i)),
    );
  }
  for (const edge of layer.querySelectorAll<SVGPathElement>('.edge[data-index]')) {
    const index = Number(edge.dataset['index']);
    const linked = hood.edges.has(index) && !fadedEdges.has(index);
    edge.classList.toggle('linked', linked);
    // A line running on through a strip has no arrowhead there.
    if (edge.dataset['through'] === undefined)
      edge.setAttribute(
        'marker-end',
        arrowOf(kindOf(edge), linked, edge.dataset['changes'] !== undefined),
      );
  }
  // A memref's line out of an op starts with the change's arrowhead again once it is no longer picked.
  for (const out of layer.querySelectorAll<SVGPathElement>('.detour'))
    out.setAttribute('marker-start', CHANGE_OUT_ARROW);
}

/** An edge's kind, from its class. */
function kindOf(edge: SVGPathElement): string {
  return /\bedge-(\w+)/.exec(edge.getAttribute('class') ?? '')?.[1] ?? '';
}
