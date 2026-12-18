import type { Op } from '../ssa/structure';
import type { NavState } from './navState';

/**
 * Several ops of one region merged into one named node that closes and opens.
 * A region op in `ops` brings its whole body along; the ops nested in it are not listed.
 */
export interface OpGroup {
  /** The ops the user chose, in source order, none twice. */
  ops: readonly Op[];
  /** What the user called it; undefined for the default name (see `groupName`). */
  name: string | undefined;
  /** Whether its ops are drawn; closed, the group is one node. */
  open: boolean;
}

/** The key of a group in `NavState.groups`: it names its ops, so no two groups share one. */
export function groupKey(ops: readonly Op[]): string {
  return `group:${ops.map((op) => op.id).join(',')}`;
}

/** A group of these ops (sorted, each once), closed unless `open`; a blank name means none. */
export function makeGroup(ops: Iterable<Op>, name?: string, open = false): OpGroup {
  const sorted = [...new Set(ops)].sort((a, b) => a.id - b.id);
  return { ops: sorted, name: cleanName(name), open };
}

/** A name as typed: trimmed, and none when nothing but spaces is left. */
export function cleanName(text: string | undefined): string | undefined {
  const trimmed = text?.trim();
  return trimmed ? trimmed : undefined;
}

/** The state with `groups` in place of its own. */
export function withGroups(state: NavState, groups: ReadonlyMap<string, OpGroup>): NavState {
  return { ...state, groups };
}

/** Whether two states have the same groups, with the same names and the same ones open. */
export function sameGroups(a: NavState['groups'], b: NavState['groups']): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [key, group] of a) {
    const other = b.get(key);
    if (!other || other.name !== group.name || other.open !== group.open) return false;
  }
  return true;
}
