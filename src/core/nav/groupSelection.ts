import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import type { Node } from './dataflow';
import { groupableOps } from './groupRules';
import type { NavState } from './navState';
import { visibleNodes } from './navState';

/**
 * The ops that nodes of the graph (by key) stand for when grouped: an op is
 * itself, a closed group is the ops the user put in it, a block argument and
 * a node no longer shown are nothing. Each once, in source order.
 */
export function opsOfKeys(graph: SsaGraph, state: NavState, keys: readonly string[]): Op[] {
  const shown = visibleNodes(graph, state);
  const nodes: Node[] = [];
  for (const key of keys) {
    const group = state.groups.get(key);
    if (group) nodes.push(...group.ops.map((op): Node => ({ kind: 'op', op })));
    else {
      const node = shown.get(key);
      if (node) nodes.push(node);
    }
  }
  return groupableOps(nodes);
}
