import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { hideNodes, pinNodes } from './actions';
import { cleanName, groupKey, makeGroup, type OpGroup, withGroups } from './groups';
import { groupBlocker } from './groupRules';
import type { NavState } from './navState';

/**
 * Group: the ops become one group, closed, named `name` (none, or only spaces,
 * for the default name). The focus doesn't change. The same state when the ops
 * can't be grouped (see `groupBlocker`). The ops between them are the caller's
 * to add (see `opsBetween`): they make no cycle only if they are in.
 */
export function groupOps(
  graph: SsaGraph,
  state: NavState,
  ops: readonly Op[],
  name?: string,
): NavState {
  const group = makeGroup(ops, name);
  if (groupBlocker(graph, state.groups, group.ops) !== undefined) return state;
  return withGroups(state, new Map([...state.groups, [groupKey(group.ops), group]]));
}

/** Ungroup: its ops stay in the graph as they were, a group around it stays around them. */
export function ungroup(state: NavState, key: string): NavState {
  if (!state.groups.has(key)) return state;
  return withGroups(state, new Map([...state.groups].filter(([k]) => k !== key)));
}

/** Rename Group: to nothing, or only spaces, gives back the default name. */
export function renameGroup(state: NavState, key: string, name: string | undefined): NavState {
  const clean = cleanName(name);
  return changed(state, key, (group) => (group.name === clean ? group : { ...group, name: clean }));
}

/** Open the group: its ops are drawn. */
export function openGroup(state: NavState, key: string): NavState {
  return changed(state, key, (group) => (group.open ? group : { ...group, open: true }));
}

/** Close the group: it is one node. */
export function closeGroup(state: NavState, key: string): NavState {
  return changed(state, key, (group) => (group.open ? { ...group, open: false } : group));
}

/** Hide, on a group: all its ops. */
export function hideGroup(graph: SsaGraph, state: NavState, key: string): NavState {
  const group = state.groups.get(key);
  return group
    ? hideNodes(
        graph,
        state,
        group.ops.map((op) => ({ kind: 'op', op })),
      )
    : state;
}

/** Pin, on a group: all its ops. */
export function pinGroup(graph: SsaGraph, state: NavState, key: string): NavState {
  const group = state.groups.get(key);
  return group
    ? pinNodes(
        graph,
        state,
        group.ops.map((op) => ({ kind: 'op', op })),
      )
    : state;
}

function changed(state: NavState, key: string, change: (group: OpGroup) => OpGroup): NavState {
  const group = state.groups.get(key);
  if (!group) return state;
  const next = change(group);
  return next === group ? state : withGroups(state, new Map(state.groups).set(key, next));
}
