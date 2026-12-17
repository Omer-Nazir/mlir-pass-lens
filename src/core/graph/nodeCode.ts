import { columnWithoutLocations, stripLocations } from '../dump/locations';
import { argumentLabels } from '../nav/argumentLabels';
import { type Node, nodeLine } from '../nav/dataflow';
import { usedAliases } from '../nav/viewLines';
import type { SsaGraph } from '../ssa/graph';
import type { CodeHint } from './codeHints';

/** A node's code, for the graph's code panel. Plain data: it is posted to the webview as is. */
export interface NodeCode {
  id: string;
  /** The op as written, body included, or the line declaring an argument; locations dropped. */
  code: string;
  /** The navigation view's region argument labels (`← %3`), at their places in `code`. */
  hints: CodeHint[];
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
  const { text, removed } = dedent(shown.map((l) => stripLocations(lines[l] ?? '')));
  return {
    id,
    code: text,
    hints: argumentLabels(graph)
      .filter((l) => first <= l.line && l.line <= end)
      .map((l) => ({
        line: l.line - first,
        column: columnWithoutLocations(lines[l.line] ?? '', l.column) - removed,
        text: l.text,
      })),
    omitted: last - end,
    aliases: usedAliases(graph, new Set(shown))
      .map((l) => stripLocations(lines[l] ?? ''))
      .join('\n'),
  };
}

/** The lines without the indentation they all share (`removed` columns), trailing spaces dropped. */
function dedent(lines: readonly string[]): { text: string; removed: number } {
  const trimmed = lines.map((l) => l.trimEnd());
  const indents = trimmed.filter((l) => l !== '').map((l) => l.length - l.trimStart().length);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return { text: trimmed.map((l) => l.slice(common)).join('\n'), removed: common };
}
