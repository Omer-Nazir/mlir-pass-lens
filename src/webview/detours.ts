import type { Point } from './layout';

/**
 * The line showing that an op modifies a memref it doesn't return: from the
 * op's bottom, with an arrowhead pointing out, to where the memref's line
 * goes on below it.
 */
export interface Detour {
  node: string;
  /** The memref, named beside its line out. */
  name: string;
  /** From the op down to where the memref's line goes on. */
  out: Point[];
  /** The middle of the name's left end. */
  label: Point;
  /** The edges that go on from the end of `out`, as indices into the layout's `edges`. */
  edges: number[];
}

/** How far below the op a change's own line goes before the memref's goes on: room for its arrowhead. */
const BELOW = 16;

/**
 * A change's line out of an op, from where it leaves the op's bottom
 * (`start`) straight down. It stops where the first of its lines (`next`,
 * each line's point after `start`) turns or ends, if that is nearer.
 */
export function changeStub(start: Point, next: readonly Point[]): Point[] {
  const below = next.flatMap((p) => (Math.abs(p.x - start.x) < 0.5 ? [p.y - start.y] : []));
  const length = Math.max(0, Math.min(BELOW, ...below));
  return [start, { x: start.x, y: start.y + length }];
}
