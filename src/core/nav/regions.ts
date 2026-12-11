import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import type { Node } from './dataflow';

/**
 * What opening a region op shows: the arguments and ops directly in its
 * regions. Nested region ops are part of it; their own bodies are not.
 */
export function regionBody(graph: SsaGraph, op: Op): Node[] {
  const body: Node[] = [];
  for (const region of op.regions) {
    for (const block of region.blocks) {
      for (const value of graph.blockArguments.get(block) ?? []) {
        body.push({ kind: 'argument', value });
      }
      for (const inner of block.ops) body.push({ kind: 'op', op: inner });
    }
  }
  return body;
}

/** The number of ops directly in an op's regions. */
export function bodyOpCount(op: Op): number {
  return op.regions.reduce(
    (n, region) => n + region.blocks.reduce((m, block) => m + block.ops.length, 0),
    0,
  );
}

/** The ops whose regions hold the node, innermost first. */
export function enclosingOps(node: Node): Op[] {
  const ops: Op[] = [];
  let region = node.kind === 'op' ? node.op.block.region : node.value.region;
  for (let owner = region.owner; owner; owner = region.owner) {
    ops.push(owner);
    region = owner.block.region;
  }
  return ops;
}
