import type { SsaGraph, Value } from './graph';
import type { Op } from './structure';

/** Where values leave a region: the op owning it, and which of its results they become. */
export interface RegionExit {
  owner: Op;
  results: Value[];
}

/**
 * Where an op hands values out of a region: through the region's
 * terminator, or by writing into an argument that stands for a result.
 */
export function regionExit(graph: SsaGraph, op: Op): RegionExit | undefined {
  return terminatorExit(graph, op) ?? outputExit(graph, op);
}

/**
 * A terminator hands its operands to its region owner's results, in order:
 * `linalg.yield %7` becomes `%6 = linalg.generic`. Recognised by structure,
 * not by name: the last op of a region's only block, without results of its
 * own and with as many operands as the owner has results. A region of several
 * blocks ends its blocks in branches between them, so it never counts.
 */
function terminatorExit(graph: SsaGraph, op: Op): RegionExit | undefined {
  const { region, ops } = op.block;
  const owner = region.owner;
  if (!owner || region.blocks.length !== 1 || ops[ops.length - 1] !== op) return undefined;
  const info = graph.info[op.id]!;
  const results = graph.info[owner.id]!.results;
  if (info.results.length > 0 || results.length === 0) return undefined;
  if (info.operands.length !== results.length) return undefined;
  return { owner, results };
}

/**
 * An op without results that takes an output argument writes the owner's
 * result through it: `dispatch.tensor.store %v, %arg2` in a
 * `flow.dispatch.workgroups`, `tensor.parallel_insert_slice %v into %o` in
 * an `scf.forall`. Ops with results only read from it. An op whose region
 * uses the argument, like `scf.forall.in_parallel` around the insert, writes
 * through it the same way.
 */
function outputExit(graph: SsaGraph, op: Op): RegionExit | undefined {
  const info = graph.info[op.id]!;
  if (info.results.length > 0) return undefined;
  for (const operand of [...info.operands, ...info.captures]) {
    const output = operand && outputResult(graph, operand);
    if (output) return { owner: output.owner, results: [output.result] };
  }
  return undefined;
}

/**
 * The owner result a region argument stands for, when the owner's header
 * declares one argument per result: `shared_outs(%o = %x)` bindings, or the
 * typed arguments left after those standing for operands
 * (`flow.dispatch.workgroups(%0) : ... = (%arg1: ..., %arg2: ...)`). Only
 * when the counts match: a tied result has no argument of its own, so the
 * order would be off. `iter_args` carry values between iterations; they
 * leave through the terminator instead.
 */
function outputResult(graph: SsaGraph, value: Value): { owner: Op; result: Value } | undefined {
  if (value.def.kind !== 'argument') return undefined;
  const { block, declaration, binding } = value.def;
  const owner = block.region.owner;
  if (!owner || owner.regions[0]?.blocks[0] !== block) return undefined;
  const { header, results } = graph.info[owner.id]!;
  if (results.length === 0) return undefined;
  const args = graph.blockArguments.get(block) ?? [];
  const fromHeader = (v: Value) =>
    v.def.kind === 'argument' && header.declarations.includes(v.def.declaration);
  const outputs =
    declaration.group === 'shared_outs'
      ? args.filter((v) => v.def.kind === 'argument' && v.def.declaration.group === 'shared_outs')
      : declaration.kind === 'typed' && !binding
        ? args.filter(
            (v) =>
              fromHeader(v) &&
              v.def.kind === 'argument' &&
              v.def.declaration.kind === 'typed' &&
              !v.def.binding,
          )
        : [];
  if (!fromHeader(value) || outputs.length !== results.length) return undefined;
  const result = results[outputs.indexOf(value)];
  return result && { owner, result };
}
