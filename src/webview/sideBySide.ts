import type { Box, Point } from './layout';

/** How far apart two lines run side by side. */
export const LANE = 10;

/**
 * A line from one section of a box to another standing beside it, as a
 * while loop's values go from `before` to `do` and back.
 */
export interface Crossing {
  id: string;
  /** Where it leaves its section: on the bottom, or on the top for one of the section's arguments. */
  from: Point;
  /** Where it enters the other section, on its top. */
  to: Point;
  source: Box;
  target: Box;
}

/**
 * Routes lines between sections standing side by side in one box: down
 * from the one, along under it to the gap between them, up the gap, along
 * above the other, and down into it; from an argument on a section's top,
 * straight over. Each line has runs of its own under the sections, in the
 * gap and above them, beyond the level runs of `others` (the box's other
 * lines), so none runs along another or through a section. Lines going
 * right go up the gap left of those going left, and lines going the same
 * way pass round each other where they can.
 */
export function routeCrossings(
  crossings: readonly Crossing[],
  others: readonly (readonly Point[])[],
): Map<string, Point[]> {
  const routes = new Map<string, Point[]>();
  if (crossings.length === 0) return routes;
  const goesRight = (c: Crossing) => c.target.x > c.source.x;
  // The line leaving nearest the gap turns into it first: the others pass under it.
  const rightward = crossings.filter(goesRight).sort((a, b) => b.from.x - a.from.x);
  const leftward = crossings.filter((c) => !goesRight(c)).sort((a, b) => a.from.x - b.from.x);
  const ordered = [...rightward, ...leftward];
  const top = Math.min(...crossings.flatMap((c) => [c.source.y, c.target.y]));
  const runs = others.flatMap(levelRuns);
  /** Above the sections, and above every other line's run there. */
  const above = Math.min(top, ...runs.filter((y) => y < top));
  ordered.forEach((c, k) => {
    const over = above - LANE * (ordered.length - k);
    if (Math.abs(c.from.y - c.source.y) < 0.5) {
      routes.set(c.id, [c.from, { x: c.from.x, y: over }, { x: c.to.x, y: over }, c.to]);
      return;
    }
    const [left, right] = goesRight(c) ? [c.source, c.target] : [c.target, c.source];
    const start = left.x + left.width;
    const step = (right.x - start) / (ordered.length + 1);
    // Each nearer its own section than the ones after it.
    const lane = goesRight(c)
      ? start + step * (k + 1)
      : right.x - step * (k - rightward.length + 1);
    const bottom = c.source.y + c.source.height;
    /** Under the section, and under every other line's run there. */
    const below = Math.max(bottom, ...runs.filter((y) => y > bottom));
    const under = below + LANE * (k + 1);
    routes.set(c.id, [
      c.from,
      { x: c.from.x, y: under },
      { x: lane, y: under },
      { x: lane, y: over },
      { x: c.to.x, y: over },
      c.to,
    ]);
  });
  return routes;
}

/** The heights of a line's level runs. */
function levelRuns(points: readonly Point[]): number[] {
  return points.flatMap((p, i) => {
    const next = points[i + 1];
    return next && Math.abs(p.y - next.y) < 0.5 && Math.abs(p.x - next.x) >= 0.5 ? [p.y] : [];
  });
}
