import type { SsaGraph, Value } from '../ssa/graph';
import type { Op } from '../ssa/structure';

/** Where an operand is written: in an op's `ins(…)` or `outs(…)` group, or in neither. */
export type OperandGroup = 'ins' | 'outs' | 'other';

/**
 * The values an op's operands name, by group, each group in operand order
 * and naming a value once. A value can be in several groups.
 */
export type OperandGroups = Record<OperandGroup, string[]>;

/**
 * The operands of an op written with `ins(…)` or `outs(…)`, by group. Found
 * by that syntax alone, so it holds for any op printed that way, named or
 * not; undefined for an op with neither. Operands the text doesn't resolve
 * are left out.
 */
export function operandGroups(graph: SsaGraph, op: Op): OperandGroups | undefined {
  const info = graph.info[op.id];
  if (!info || !info.header.operands.some((slot) => slot.group !== 'plain')) return undefined;
  const groups: OperandGroups = { ins: [], outs: [], other: [] };
  info.header.operands.forEach((slot, i) => {
    const value = info.operands[i];
    const list = groups[slot.group === 'plain' ? 'other' : slot.group];
    if (value && !list.includes(value.name)) list.push(value.name);
  });
  return groups;
}

/**
 * How fixed the places of an op's operand lines are in the graph: `ins` left
 * of a tick and `outs` right of it, each in operand order (`ordered`) or in
 * the order that crosses fewest lines (`grouped`); or wherever crosses fewest
 * lines, with no tick (`free`).
 */
export type InsAndOuts = 'ordered' | 'grouped' | 'free';

export const INS_AND_OUTS: readonly InsAndOuts[] = ['ordered', 'grouped', 'free'];

export function isInsAndOuts(value: unknown): value is InsAndOuts {
  return INS_AND_OUTS.some((mode) => mode === value);
}

/**
 * For a region argument that stands for an operand in an `ins(…)` or
 * `outs(…)` group (`%in`, `%out` of a `linalg.generic`), that group.
 */
export function argumentGroup(graph: SsaGraph, value: Value): 'ins' | 'outs' | undefined {
  const binding = value.def.kind === 'argument' ? value.def.binding : undefined;
  if (!binding || binding.kind === 'binding') return undefined;
  const group = graph.info[binding.op.id]?.header.operands[binding.operand]?.group;
  return group === 'ins' || group === 'outs' ? group : undefined;
}
