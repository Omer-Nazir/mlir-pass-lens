import type { SsaGraph, Value } from './graph';
import { regionExit, whileLoop } from './regionExit';
import type { Op } from './structure';

/** The value a bound block argument stands for (`%acc` → `%init`), if any. */
export function boundValue(graph: SsaGraph, value: Value): Value | undefined {
  if (value.def.kind !== 'argument' || !value.def.binding) return undefined;
  const { op, operand } = value.def.binding;
  return graph.info[op.id]!.operands[operand];
}

/**
 * The operand a loop's terminator passes into one of its region's arguments
 * for the next iteration, and that terminator: `%next` for `%acc` in
 * `scf.for ... iter_args(%acc = %init)` ending in `scf.yield %next`. In a
 * while loop, `scf.yield` carries its operands back into the `before`
 * region's arguments, and `scf.condition` passes those after the condition on
 * to the `do` region's. Matched by position; none when the terminator's
 * operands don't match the arguments one to one. It can be the argument itself.
 */
export function carriedOperand(
  graph: SsaGraph,
  value: Value,
): { value: Value; terminator: Op } | undefined {
  if (value.def.kind !== 'argument') return undefined;
  const { block, declaration, binding } = value.def;
  const owner = block.region.owner;
  if (!owner) return undefined;
  let args: Value[];
  let operands: (Value | undefined)[];
  let terminator: Op | undefined;
  const loop = whileLoop(graph, owner);
  if (loop) {
    if (block !== loop.before && block !== loop.after) return undefined;
    terminator = block === loop.before ? loop.yield : loop.condition;
    args = graph.blockArguments.get(block) ?? [];
    operands = graph.info[terminator.id]!.operands.slice(terminator === loop.condition ? 1 : 0);
  } else {
    if (declaration.group !== 'iter_args' || binding?.kind !== 'binding' || binding.op !== owner)
      return undefined;
    terminator = block.ops[block.ops.length - 1];
    if (!terminator || regionExit(graph, terminator)?.owner !== owner) return undefined;
    args = (graph.blockArguments.get(block) ?? []).filter(
      (v) => v.def.kind === 'argument' && v.def.declaration.group === 'iter_args',
    );
    operands = graph.info[terminator.id]!.operands;
  }
  if (operands.length !== args.length) return undefined;
  const next = operands[args.indexOf(value)];
  return next && { value: next, terminator };
}
