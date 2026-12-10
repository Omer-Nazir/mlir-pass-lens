import type { NameAt, SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { type Focus, focusOnValue } from './navState';

/** The SSA name whose span holds this column, if any. */
export function nameAt(graph: SsaGraph, line: number, column: number): NameAt | undefined {
  return graph.namesByLine.get(line)?.find((n) => column >= n.start && column <= n.end);
}

/** The innermost op whose header holds this line. */
export function opAtLine(graph: SsaGraph, line: number): Op | undefined {
  let found: Op | undefined;
  for (const op of graph.structure.ops) {
    if (op.startLine > line) break;
    if (line <= op.headerEndLine) found = op;
  }
  return found;
}

/**
 * The focus for a cursor (SPEC §5.1): the SSA value under it, otherwise the
 * op on its line, meaning its first result, or the op itself when it has no
 * results.
 */
export function focusAt(graph: SsaGraph, line: number, column: number): Focus | undefined {
  const name = nameAt(graph, line, column);
  if (name) return focusOnValue(name.value);
  const op = opAtLine(graph, line);
  if (!op) return undefined;
  const first = graph.info[op.id]!.results[0];
  return first ? focusOnValue(first) : { node: { kind: 'op', op }, value: undefined };
}
