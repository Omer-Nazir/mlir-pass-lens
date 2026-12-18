import { label } from '../graph/graphModel';
import { BUILT_IN_QUOTED_NAME_OPS, type QuotedNameOps } from '../graph/quotedName';
import type { SsaGraph } from '../ssa/graph';
import type { OpGroup } from './groups';

/**
 * What the group is called: the name the user gave it, else the label of its
 * last op in source order, as the graph writes it (`%s = arith.addf`).
 */
export function groupName(
  graph: SsaGraph,
  group: OpGroup,
  quotedOps: QuotedNameOps = BUILT_IN_QUOTED_NAME_OPS,
): string {
  return group.name ?? defaultGroupName(graph, group, quotedOps);
}

/** The name a group gets without one; what the naming box shows greyed. */
export function defaultGroupName(
  graph: SsaGraph,
  group: Pick<OpGroup, 'ops'>,
  quotedOps: QuotedNameOps = BUILT_IN_QUOTED_NAME_OPS,
): string {
  const last = group.ops[group.ops.length - 1];
  return last ? label(graph, { kind: 'op', op: last }, quotedOps) : '';
}
