import type { GraphEdge } from '../core/graph/graphModel';

/** What the pointer on a memref's line says, where the line alone doesn't. */
export function aboutMemref({ kind, value, as }: GraphEdge): string | undefined {
  if (kind === 'memory')
    return as === undefined ? `${value}, modified` : `${value}, modified as ${as}`;
  if (kind === 'leave') return `${value}, modified in the region`;
  if (kind === 'next') return `${value}, as this iteration leaves it for the next`;
  return undefined;
}
