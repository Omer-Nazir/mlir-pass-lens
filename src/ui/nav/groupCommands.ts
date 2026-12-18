import type { GroupAction } from '../../core/graph/graphMessages';
import { quotedNameOps } from '../../core/graph/quotedName';
import {
  closeGroup,
  groupOps,
  hideGroup,
  openGroup,
  pinGroup,
  renameGroup,
  ungroup,
} from '../../core/nav/groupActions';
import { defaultGroupName } from '../../core/nav/groupName';
import { groupableOps, groupBlocker, opsBetween } from '../../core/nav/groupRules';
import { opsOfKeys } from '../../core/nav/groupSelection';
import { readSetting } from '../settings';
import { askAddBetween, askGroupName } from './askGroup';
import type { Navigation } from './navigation';
import type { NavView } from './navView';
import { label } from '../../core/graph/nodeLabel';

/** The name a group gets without one, as the graph writes labels. */
function defaultName(view: NavView, ops: Parameters<typeof defaultGroupName>[1]): string {
  const quoted = quotedNameOps(readSetting<unknown>('graph.quotedNameOps', undefined));
  return defaultGroupName(view.graph, ops, quoted);
}

/** Whether the nodes (by key) can be grouped: what decides if a menu offers Group. */
export function canGroupNodes(view: NavView, keys: readonly string[]): boolean {
  const ops = opsOfKeys(view.graph, view.state, keys);
  return groupBlocker(view.graph, view.state.groups, ops) === undefined;
}

/**
 * Group Nodes: asks to add the ops that lie between the chosen ones if there
 * are any, then for a name. Declining or cancelling makes no group.
 */
export async function groupNodes(
  navigation: Navigation,
  view: NavView,
  keys: readonly string[],
): Promise<void> {
  let ops = opsOfKeys(view.graph, view.state, keys);
  if (groupBlocker(view.graph, view.state.groups, ops) !== undefined) return;
  const between = opsBetween(view.graph, ops);
  if (between.length > 0) {
    const quoted = quotedNameOps(readSetting<unknown>('graph.quotedNameOps', undefined));
    const labels = between.map((op) => label(view.graph, { kind: 'op', op }, quoted));
    if (!(await askAddBetween(labels))) return;
    ops = groupableOps([...ops, ...between].map((op) => ({ kind: 'op' as const, op })));
  }
  const name = await askGroupName(defaultName(view, { ops }));
  if (name === undefined) return;
  await navigation.run(view, () => ({ state: groupOps(view.graph, view.state, ops, name) }));
}

/** What a group's menu chose: each is one change, one undo. */
export async function groupCommand(
  navigation: Navigation,
  view: NavView,
  key: string,
  action: GroupAction,
): Promise<void> {
  const group = view.state.groups.get(key);
  if (!group) return;
  if (action === 'rename') {
    const name = await askGroupName(defaultName(view, group), true, group.name);
    if (name === undefined) return;
    return navigation.run(view, () => ({ state: renameGroup(view.state, key, name) }));
  }
  const change = {
    ungroup: () => ungroup(view.state, key),
    hide: () => hideGroup(view.graph, view.state, key),
    pin: () => pinGroup(view.graph, view.state, key),
  }[action];
  return navigation.run(view, () => ({ state: change() }));
}

/** A group's chevron: open or close it, one change, one undo. */
export function setGroupOpen(
  navigation: Navigation,
  view: NavView,
  key: string,
  open: boolean,
): Promise<void> {
  return navigation.run(view, () => ({
    state: open ? openGroup(view.state, key) : closeGroup(view.state, key),
  }));
}
