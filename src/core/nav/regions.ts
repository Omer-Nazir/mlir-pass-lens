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

/** Every region op with a body, in text order. */
export function opsWithBody(graph: SsaGraph): Op[] {
  return graph.structure.ops.filter((op) => bodyOpCount(op) > 0);
}

/** The region ops with a body that are not among `ops`: the closed ones, given the open ones. */
export function otherOpsWithBody(graph: SsaGraph, ops: Iterable<Op | undefined>): Op[] {
  const given = new Set(ops);
  return opsWithBody(graph).filter((op) => !given.has(op));
}

/** What can be done at once to the regions in an op: to those directly in it, or to all. */
export type SubRegionWay = 'collapse' | 'collapseAll' | 'expand' | 'expandAll';

/**
 * For each op with region ops in it, what Collapse and Expand (All) Sub-Regions
 * would change: collapsing with one of them shown open, expanding with one of
 * them, or the op's own region, closed.
 */
export function subRegionWays(
  graph: SsaGraph,
  isOpen: (op: Op) => boolean,
  isShown: (op: Op) => boolean,
): Map<Op, Set<SubRegionWay>> {
  const ways = new Map<Op, Set<SubRegionWay>>();
  for (const op of opsWithBody(graph)) {
    const open = isOpen(op);
    enclosingOps({ kind: 'op', op }).forEach((owner, i) => {
      let own = ways.get(owner);
      if (!own) ways.set(owner, (own = new Set(isOpen(owner) ? [] : ['expand', 'expandAll'])));
      const direct = i === 0;
      if (!open) {
        own.add('expandAll');
        if (direct) own.add('expand');
      } else if (isShown(op)) {
        own.add('collapseAll');
        if (direct) own.add('collapse');
      }
    });
  }
  return ways;
}

/** `func.func`, `util.func`, `llvm.func`, or a plain `func`. */
const FUNCTION = /(^|\.)func$/;

/**
 * The regions to open for an overview: the functions and what is around them,
 * but nothing in a function. The top-level ops when there is no function.
 */
export function overviewOps(graph: SsaGraph): Op[] {
  const functions = opsWithBody(graph).filter((op) => FUNCTION.test(op.name));
  if (functions.length === 0)
    return graph.structure.root.blocks.flatMap((b) => b.ops.filter((op) => bodyOpCount(op) > 0));
  const around = functions.flatMap((op) => enclosingOps({ kind: 'op', op }));
  return [...new Set([...functions, ...around])];
}

/** The ops in no region. */
export function topLevel(graph: SsaGraph): Node[] {
  return graph.structure.root.blocks.flatMap((block) =>
    block.ops.map((op): Node => ({ kind: 'op', op })),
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
