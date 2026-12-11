import type { SsaGraph, Value } from './graph';
import type { Op } from './structure';

/** Where values leave a region: the op owning it, and which of its results they become. */
export interface RegionExit {
  owner: Op;
  results: Value[];
}

/**
 * A terminator hands its operands to its region owner's results, in order:
 * `linalg.yield %7` becomes `%6 = linalg.generic`. Recognised by structure,
 * not by name: the last op of a region's only block, without results of its
 * own and with as many operands as the owner has results. A region of several
 * blocks ends its blocks in branches between them, so it never counts.
 */
export function regionExit(graph: SsaGraph, op: Op): RegionExit | undefined {
  const { region, ops } = op.block;
  const owner = region.owner;
  if (!owner || region.blocks.length !== 1 || ops[ops.length - 1] !== op) return undefined;
  const info = graph.info[op.id]!;
  const results = graph.info[owner.id]!.results;
  if (info.results.length > 0 || results.length === 0) return undefined;
  if (info.operands.length !== results.length) return undefined;
  return { owner, results };
}
