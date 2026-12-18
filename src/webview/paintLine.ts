import type { PickedLine } from './pickedLine';

/** The arrowhead of a picked line, in the focus border colour. */
export const PICKED_ARROW = 'url(#arrow-picked)';
/** The arrowhead pointing out of an op at the start of a picked memref's line out of it. */
export const PICKED_OUT_ARROW = 'url(#arrow-picked-out)';

/**
 * Draws a double-clicked line over the colours `paint` gave: the line and
 * the shared parts it runs along in the focus border colour, the nodes at
 * its ends as they are, and everything else faded, the selection's colours
 * with it. Without a line, takes the line's own colour off again; `paint`
 * undoes the rest.
 */
export function paintLine(layer: SVGGElement, line: PickedLine | undefined): void {
  if (!line) {
    for (const part of layer.querySelectorAll('.picked')) part.classList.remove('picked');
    return;
  }
  const { edges, ends } = line;
  for (const node of layer.querySelectorAll<SVGGElement>('.node'))
    node.classList.toggle('faded', !ends.has(node.dataset['id'] ?? ''));
  for (const section of layer.querySelectorAll<SVGGElement>('.section')) {
    const owner = section.dataset['owner'];
    section.classList.toggle('faded', owner !== undefined && !ends.has(owner));
  }
  for (const edge of layer.querySelectorAll<SVGPathElement>('.edge[data-index]')) {
    const picked = edges.has(Number(edge.dataset['index']));
    edge.classList.toggle('picked', picked);
    edge.classList.toggle('faded', !picked);
    // A line running on through a strip has no arrowhead there.
    if (picked && edge.dataset['through'] === undefined)
      edge.setAttribute('marker-end', PICKED_ARROW);
  }
  // What it shares with other lines, their dots and names: picking a branch lights up the
  // line back to the producer, and the other branches fade.
  for (const part of layer.querySelectorAll<SVGElement>('[data-edges]')) {
    const indices = (part.dataset['edges'] ?? '').split(' ').map(Number);
    const picked = indices.some((i) => edges.has(i));
    part.classList.toggle('picked', picked);
    part.classList.toggle('faded', !picked);
    if (picked && part.classList.contains('detour'))
      part.setAttribute('marker-start', PICKED_OUT_ARROW);
  }
}
