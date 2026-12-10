import type { Block, Op } from '../ssa/structure';
import type { Node } from './dataflow';

/**
 * The source lines that show a node. An op with regions shows its header
 * and the `}` lines of its regions; its body follows the normal rules (SPEC
 * §5.3). A region-less op shows its whole statement. A block argument shows
 * the lines that declare it.
 */
export function nodeLines(node: Node): number[] {
  if (node.kind === 'op') return opFrameLines(node.op);
  const def = node.value.def;
  if (def.kind !== 'argument') return [];
  const { block } = def;
  if (
    block.labelLine !== undefined &&
    node.value.span.line >= block.labelLine &&
    node.value.span.line <= (block.labelEndLine ?? block.labelLine)
  ) {
    return range(block.labelLine, block.labelEndLine ?? block.labelLine);
  }
  const opener = block.region.opener;
  if (opener && node.value.span.line >= opener.start && node.value.span.line <= opener.end) {
    return range(opener.start, opener.end);
  }
  const owner = block.region.owner;
  return owner ? range(owner.startLine, owner.headerEndLine) : [node.value.span.line];
}

/** Header lines and region-closing lines of an op; its whole statement if it has no regions. */
export function opFrameLines(op: Op): number[] {
  if (op.regions.length === 0) return range(op.startLine, op.endLine);
  const lines = range(op.startLine, op.headerEndLine);
  for (const region of op.regions) {
    if (region.closer) lines.push(...range(region.closer.start, region.closer.end));
  }
  return lines;
}

/** The lines of a block's `^bb` label; none for an unlabelled entry block. */
export function blockLabelLines(block: Block): number[] {
  return block.labelLine === undefined
    ? []
    : range(block.labelLine, block.labelEndLine ?? block.labelLine);
}

export function range(start: number, end: number): number[] {
  const out: number[] = [];
  for (let i = start; i <= end; i++) out.push(i);
  return out;
}
