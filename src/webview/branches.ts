import type { EdgeKind } from '../core/graph/graphModel';
import type { Point } from './layout';

/** The line several edges share, from where it starts down to where they part. */
export interface Trunk {
  points: Point[];
  /** The edges, as indices into the layout's `edges`. */
  edges: number[];
}

/** One value's edges drawn as a line that branches. */
export interface Branches {
  trunks: Trunk[];
  /** Where they part, and the edges that do. */
  splits: { at: Point; edges: number[] }[];
  /** Each edge's points, with the one where it leaves the others, and the index of that. */
  ends: Map<number, { points: Point[]; branch: number }>;
}

/** Places closer than this are the same. */
const NEAR = 0.5;

/** An edge followed from its start: `next` is the index of the first of its points still ahead. */
interface Walk {
  edge: number;
  points: readonly Point[];
  next: number;
}

/**
 * Finds what edges starting at one point share. ELK runs them together up to
 * where they part, but gives each a route of its own.
 */
export function branchesOf(edges: ReadonlyMap<number, readonly Point[]>): Branches {
  const result: Branches = { trunks: [], splits: [], ends: new Map() };
  const walks = [...edges].map(([edge, points]): Walk => ({ edge, points, next: 1 }));
  for (const { edge, points } of walks) result.ends.set(edge, { points: [...points], branch: 0 });
  const start = walks[0]?.points[0];
  if (!start) return result;
  const groups = [{ at: start, walks }];
  for (let group = groups.pop(); group; group = groups.pop()) {
    let { at } = group;
    const trunk = [at];
    for (;;) {
      const ways = new Map<string, Walk[]>();
      for (const walk of group.walks) {
        while (walk.next < walk.points.length && isNear(walk.points[walk.next]!, at)) walk.next++;
        const way = wayFrom(at, walk.points[walk.next]);
        const list = ways.get(way);
        if (list) list.push(walk);
        else ways.set(way, [walk]);
      }
      if (ways.size > 1) {
        const all = group.walks.map((walk) => walk.edge);
        if (trunk.length > 1) result.trunks.push({ points: trunk, edges: all });
        result.splits.push({ at, edges: all });
        for (const walk of group.walks) {
          const rest = walk.points.slice(walk.next);
          const before = walk.points.slice(0, walk.next);
          // In place of a point it turns at, or between two.
          if (isNear(before[before.length - 1]!, at)) before.pop();
          result.ends.set(walk.edge, { points: [...before, at, ...rest], branch: before.length });
        }
        for (const walks of ways.values()) if (walks.length > 1) groups.push({ at, walks });
        break;
      }
      const ahead = group.walks.flatMap((walk) => walk.points[walk.next] ?? []);
      // They end together, or there is only one.
      if (ahead.length === 0 || group.walks.length === 1) break;
      const from = at;
      at = ahead.reduce((a, b) => (distance(from, b) < distance(from, a) ? b : a));
      trunk.push(at);
    }
  }
  return result;
}

/** The kinds of edge drawn with the same dashes: what a loop carries round, and a memref out of a region or round a loop. */
const DASHED: readonly EdgeKind[] = ['carry', 'leave', 'next'];

/**
 * What a trunk is drawn as: dashed or dotted when all of its edges are, else
 * solid. A change to a memref is drawn as the lines it shares one with, up
 * to the dot where it leaves them, so that no dotted line runs along another.
 */
export function trunkKind(all: readonly EdgeKind[]): EdgeKind {
  const others = all.filter((kind) => kind !== 'memory');
  const kinds = others.length > 0 ? others : all;
  const [first = 'use'] = kinds;
  const alike = (kind: EdgeKind) =>
    kind === first || (DASHED.includes(kind) && DASHED.includes(first));
  return kinds.every(alike) ? first : 'use';
}

/** Which way a line goes on: along an axis, or else to a point of its own. */
function wayFrom(at: Point, to: Point | undefined): string {
  if (!to) return 'ends';
  const [dx, dy] = [to.x - at.x, to.y - at.y];
  if (Math.abs(dx) < NEAR) return dy > 0 ? 'down' : 'up';
  if (Math.abs(dy) < NEAR) return dx > 0 ? 'right' : 'left';
  return `${to.x} ${to.y}`;
}

function distance(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Whether two places are the same. */
export function isNear(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < NEAR && Math.abs(a.y - b.y) < NEAR;
}
