import type { SsaGraph, Value } from '../ssa/graph';
import {
  consumerPoints,
  type Node,
  nodeKey,
  type Point,
  pointKey,
  pointOwner,
  pointTargets,
  producerPoints,
} from './dataflow';

export type RemainingIr = 'gaps' | 'hidden';

/** What the view is about: a value, or an op without results (SPEC §5.1). */
export interface Focus {
  node: Node;
  /** The focused value; undefined when the focus is an op with no results. */
  value: Value | undefined;
}

/** The state of a navigation view (SPEC §5.4). Treated as immutable. */
export interface NavState {
  focus: Focus;
  /** Producer and consumer expansion points, by point key. */
  points: ReadonlyMap<string, Point>;
  remaining: RemainingIr;
}

export function focusOnValue(value: Value): Focus {
  const node: Node =
    value.def.kind === 'result' ? { kind: 'op', op: value.def.op } : { kind: 'argument', value };
  return { node, value };
}

/** The focus node expanded in both directions; nothing else (SPEC §5.4). */
export function initialPoints(graph: SsaGraph, focus: Node): Map<string, Point> {
  const points = new Map<string, Point>();
  for (const p of [...producerPoints(graph, focus), ...consumerPoints(graph, focus)]) {
    points.set(pointKey(p), p);
  }
  return points;
}

export function initialState(graph: SsaGraph, focus: Focus, remaining: RemainingIr): NavState {
  return { focus, points: initialPoints(graph, focus.node), remaining };
}

/**
 * Visible nodes, recomputed from scratch: the focus and every node reachable
 * from it by following edges out of expanded points. A point on a node that
 * is no longer reachable lies dormant, so collapsing one path keeps whatever
 * another path still reaches.
 */
export function visibleNodes(graph: SsaGraph, state: NavState): Map<string, Node> {
  const byOwner = new Map<string, Point[]>();
  for (const point of state.points.values()) {
    const owner = nodeKey(pointOwner(point));
    const list = byOwner.get(owner);
    if (list) list.push(point);
    else byOwner.set(owner, [point]);
  }
  const visible = new Map<string, Node>([[nodeKey(state.focus.node), state.focus.node]]);
  const queue = [state.focus.node];
  while (queue.length > 0) {
    const node = queue.pop()!;
    for (const point of byOwner.get(nodeKey(node)) ?? []) {
      for (const target of pointTargets(graph, point)) {
        const key = nodeKey(target);
        if (visible.has(key)) continue;
        visible.set(key, target);
        queue.push(target);
      }
    }
  }
  return visible;
}
