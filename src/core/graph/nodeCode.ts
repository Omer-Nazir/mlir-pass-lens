import { stripLocations } from '../dump/locations';
import { type Node, nodeLine } from '../nav/dataflow';
import { usedAliases } from '../nav/viewLines';
import type { SsaGraph } from '../ssa/graph';

/** A node's code, for the graph's code panel. Plain data: it is posted to the webview as is. */
export interface NodeCode {
  id: string;
  /** The op as written, body included, or the line declaring an argument; locations dropped. */
  code: string;
  /** Lines past the limit, left out of `code`. */
  omitted: number;
  /** The definitions of the aliases the code names (`#map = affine_map<...>`), each in full. */
  aliases: string;
}

/** A dispatch's body can run to thousands of lines: the panel shows the start. */
export const CODE_LINE_LIMIT = 400;

export function nodeCode(
  graph: SsaGraph,
  id: string,
  node: Node,
  limit = CODE_LINE_LIMIT,
): NodeCode {
  const { lines } = graph.structure.scanned;
  const first = nodeLine(node);
  const last = node.kind === 'op' ? node.op.endLine : first;
  const end = Math.min(last, first + limit - 1);
  const shown: number[] = [];
  for (let line = first; line <= end; line++) shown.push(line);
  const text = (at: readonly number[]) => dedent(at.map((l) => stripLocations(lines[l] ?? '')));
  return {
    id,
    code: text(shown),
    omitted: last - end,
    aliases: usedAliases(graph, new Set(shown))
      .map((l) => stripLocations(lines[l] ?? ''))
      .join('\n'),
  };
}

/** The lines without the indentation they all share, trailing spaces dropped. */
function dedent(lines: readonly string[]): string {
  const trimmed = lines.map((l) => l.trimEnd());
  const indents = trimmed.filter((l) => l !== '').map((l) => l.length - l.trimStart().length);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return trimmed.map((l) => l.slice(common)).join('\n');
}
