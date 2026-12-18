import type { Node } from '../nav/dataflow';
import type { SsaGraph } from '../ssa/graph';
import { type QuotedNameOps, quotedName } from './quotedName';
import { OP_NAME_LIMIT, shortOpName } from './shortOpName';

/**
 * `%0 = arith.addf`, `%5:2 = scf.for`, `func.return`, `%1 = "onnx.Relu"` for
 * an op wrapping another by name; an argument's own name.
 */
export function label(graph: SsaGraph, node: Node, quotedOps: QuotedNameOps): string {
  if (node.kind === 'argument') return node.value.name;
  const results = graph.info[node.op.id]!.header.results;
  const names = results.map((r) => (r.count > 1 ? `${r.name}:${r.count}` : r.name)).join(', ');
  const quoted = quotedName(graph.structure.scanned, node.op, quotedOps);
  // The quotes count towards the limit, so a quoted name is as wide as any other.
  const name =
    quoted === undefined
      ? shortOpName(node.op.name)
      : `"${shortOpName(quoted, OP_NAME_LIMIT - 2)}"`;
  return names ? `${names} = ${name}` : name;
}
