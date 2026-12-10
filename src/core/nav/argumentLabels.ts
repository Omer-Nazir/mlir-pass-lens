import type { SsaGraph, Value } from '../ssa/graph';
import { boundValue } from './dataflow';

/** A `← %3` / `← %4 (out)` label after a region argument (SPEC §5.2). Lines are source lines. */
interface ArgumentLabel {
  line: number;
  /** Where the argument's type ends: the label goes there. */
  column: number;
  text: string;
  argument: Value;
  /** The operand's value; undefined when it doesn't resolve (the label still shows its name). */
  operand: Value | undefined;
}

const labelsByGraph = new WeakMap<SsaGraph, ArgumentLabel[]>();

/**
 * Labels for the block arguments that stand for an `ins(...)`/`outs(...)`
 * operand. Bindings that already show their operand in the text
 * (`iter_args(%acc = %init)`) get none, and neither do arguments when the
 * counts don't match (they have no binding then).
 */
export function argumentLabels(graph: SsaGraph): ArgumentLabel[] {
  const cached = labelsByGraph.get(graph);
  if (cached) return cached;
  const labels: ArgumentLabel[] = [];
  labelsByGraph.set(graph, labels);
  const { clean } = graph.structure.scanned;
  for (const argument of graph.values) {
    const def = argument.def;
    if (def.kind !== 'argument' || !def.binding || def.binding.kind === 'binding') continue;
    const operand = boundValue(graph, argument);
    const slot = graph.info[def.binding.op.id]!.header.operands[def.binding.operand];
    if (!slot) continue;
    const { line, end } = argument.span;
    labels.push({
      line,
      column: typeEnd(clean[line] ?? '', end),
      text: `← ${slot.name}${def.binding.kind === 'outs' ? ' (out)' : ''}`,
      argument,
      operand,
    });
  }
  return labels;
}

/**
 * The column where an argument's `: type` ends: the next `,` or `)` outside
 * brackets. Inside a block label `<>` only nest types (`tensor<4x8xf32,
 * #enc>`), so they are counted here.
 */
function typeEnd(line: string, from: number): number {
  let depth = 0;
  let i = from;
  for (; i < line.length; i++) {
    const ch = line[i]!;
    if ('([{<'.includes(ch)) depth++;
    else if (')]}>'.includes(ch)) {
      if (depth === 0) break;
      depth--;
    } else if (ch === ',' && depth === 0) break;
  }
  while (i > from && line[i - 1] === ' ') i--;
  return i;
}
