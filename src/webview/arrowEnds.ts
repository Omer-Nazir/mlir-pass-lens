import type { Layout } from './layout';

/**
 * Whether each line ends in an arrowhead, by index into the layout's edges.
 * A line that ends at another one going on has none. Nor has a value bound
 * to an argument used inside: it runs on through the region's strip as that
 * argument's line. A value a loop carries does: it comes from elsewhere and
 * meets that line where it arrives. So does a change the next iteration
 * reads, where it meets the memref's line under the loop's top.
 */
export function arrowEnds(layout: Pick<Layout, 'edges' | 'strips'>): boolean[] {
  const through = new Set(
    [...layout.strips.values()].flat().flatMap((name) => (name.used ? [name.id] : [])),
  );
  return layout.edges.map(
    ({ kind, target, open }) =>
      kind === 'carry' || kind === 'next' || (!open && !through.has(target)),
  );
}
