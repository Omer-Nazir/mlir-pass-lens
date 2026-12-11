import type { SsaGraph } from '../ssa/graph';
import type { Op } from '../ssa/structure';
import { aliasLines } from './aliasLines';
import type { Node } from './dataflow';
import { nodeLines, opFrameLines, range } from './nodeLines';

/** A region op longer than this shows only its header and closing lines: its body would bury it. */
export const MAX_OP_LINES = 40;

/**
 * The source of one node on its own: an op's lines (a long body left out),
 * or the lines declaring an argument under its op's header, after the alias
 * definitions they use. Left-out lines become one comment saying how many.
 */
export function nodeCode(graph: SsaGraph, node: Node): string {
  const { lines } = graph.structure.scanned;
  const own = node.kind === 'op' ? opLines(node.op) : argumentLines(node);
  const aliases = aliasLines(graph, own);
  const code = dedent(withGaps(lines, own));
  return [
    ...aliases.map((line) => lines[line] ?? ''),
    ...(aliases.length > 0 ? [''] : []),
    ...code,
  ].join('\n');
}

function opLines(op: Op): number[] {
  const whole = range(op.startLine, op.endLine);
  return whole.length <= MAX_OP_LINES ? whole : opFrameLines(op);
}

/** The owning op's header, then the lines that declare the argument. */
function argumentLines(node: Node): number[] {
  const owner =
    node.kind === 'argument' && node.value.def.kind === 'argument'
      ? node.value.def.block.region.owner
      : undefined;
  const header = owner ? range(owner.startLine, owner.headerEndLine) : [];
  return [...new Set([...header, ...nodeLines(node)])].sort((a, b) => a - b);
}

/** The lines in order, each run of skipped lines replaced by a comment at their indent. */
function withGaps(lines: readonly string[], shown: readonly number[]): string[] {
  const out: string[] = [];
  shown.forEach((line, i) => {
    const previous = shown[i - 1];
    if (previous !== undefined && line > previous + 1) {
      const skipped = line - previous - 1;
      const indent = /^\s*/.exec(lines[previous + 1] ?? '')?.[0] ?? '';
      out.push(`${indent}// … ${skipped} ${skipped === 1 ? 'line' : 'lines'}`);
    }
    out.push(lines[line] ?? '');
  });
  return out;
}

/** Removes the indent all non-blank lines share: the op reads from the left edge. */
function dedent(lines: string[]): string[] {
  const indents = lines
    .filter((line) => line.trim() !== '')
    .map((line) => /^\s*/.exec(line)?.[0].length ?? 0);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(Math.min(common, /^\s*/.exec(line)?.[0].length ?? 0)));
}
