import type { Layout, PlacedEdge } from './layout';

/**
 * Whether each line ends in an arrowhead, by index into the layout's edges.
 * A line that ends at another one going on has none. Nor has a value bound
 * to an argument used inside: it runs on through the region's strip as that
 * argument's line. A value a loop carries does: it comes from elsewhere and
 * meets that line where it arrives.
 */
export function arrowEnds(layout: Pick<Layout, 'edges' | 'strips'>): boolean[] {
  const through = new Set(
    [...layout.strips.values()].flat().flatMap((name) => (name.used ? [name.id] : [])),
  );
  return layout.edges.map((edge) => endsInArrow(edge, through));
}

function endsInArrow(
  { kind, target, open }: Pick<PlacedEdge, 'kind' | 'target' | 'open'>,
  through: ReadonlySet<string>,
): boolean {
  if (kind === 'carry') return true;
  return !open && !through.has(target);
}
