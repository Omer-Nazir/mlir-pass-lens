import { opNameOfLine } from '../dump/header';
import { scanText, type ScannedText } from './statements';

export interface Op {
  /** Index in `IrStructure.ops`, which is text order. */
  id: number;
  /** For display, badges and the trivial-source check only; the graph never depends on it. */
  name: string;
  /** First line (the header) and last line of the header statement. */
  startLine: number;
  headerEndLine: number;
  /** Last line: the header's end, or the `}` closing its last region. */
  endLine: number;
  /** The block this op sits in. */
  block: Block;
  regions: Region[];
}

export interface Region {
  /** Undefined for the top level of the text. */
  owner: Op | undefined;
  /** Index among the owner's regions. */
  index: number;
  blocks: Block[];
  parent: Block | undefined;
  /**
   * For a region after the first: the `}` statement that opened it, which can
   * declare its arguments (`} count(%arg2: index) -> (index) {`).
   */
  opener: { start: number; end: number } | undefined;
  /** The `}` statement that closes it; undefined in truncated text. */
  closer: { start: number; end: number } | undefined;
}

export interface Block {
  region: Region;
  /** Index among the region's blocks. */
  index: number;
  /** The `^bb` label line; undefined for an entry block printed without one. */
  labelLine: number | undefined;
  /** Last line of the label statement (labels can wrap). */
  labelEndLine: number | undefined;
  ops: Op[];
}

export interface IrStructure {
  scanned: ScannedText;
  /** The top level: one region with one block holding the top-level ops. */
  root: Region;
  /** Every op, in text order. */
  ops: Op[];
}

/**
 * Builds ops, regions and blocks from statements (SPEC §6.3). Ops are
 * recognised by structure: inside a region, every statement that isn't a
 * block label or a closing `}` is an op.
 */
export function parseStructure(text: string): IrStructure {
  const scanned = scanText(text);
  const root = newRegion(undefined, 0, undefined);
  const ops: Op[] = [];
  /** Regions currently open, innermost last; the root never closes. */
  const open: Region[] = [root];
  const current = (): Region => open[open.length - 1]!;
  const lastBlock = (region: Region): Block => region.blocks[region.blocks.length - 1]!;

  for (const st of scanned.statements) {
    if (st.kind === 'label') {
      const region = current();
      let block = lastBlock(region);
      // The first label of a region names its entry block if nothing came before it.
      if (block.labelLine !== undefined || block.ops.length > 0) block = newBlock(region);
      block.labelLine = st.startLine;
      block.labelEndLine = st.endLine;
    } else if (st.kind === 'close') {
      if (open.length === 1) continue; // A stray `}`: nothing to close.
      const region = open.pop()!;
      region.closer = { start: st.startLine, end: st.endLine };
      const owner = region.owner!;
      owner.endLine = st.endLine;
      if (st.opensRegion) {
        const region = newRegion(owner, owner.regions.length, owner.block);
        region.opener = { start: st.startLine, end: st.endLine };
        open.push(region);
      }
    } else {
      const block = lastBlock(current());
      const op: Op = {
        id: ops.length,
        name: opName(scanned.lines[st.startLine]!, block.region.owner),
        startLine: st.startLine,
        headerEndLine: st.endLine,
        endLine: st.endLine,
        block,
        regions: [],
      };
      ops.push(op);
      block.ops.push(op);
      if (st.opensRegion) open.push(newRegion(op, 0, block));
    }
  }
  // Truncated text: ops whose regions never close end at the last line.
  for (const region of open.slice(1)) region.owner!.endLine = scanned.lines.length - 1;
  return { scanned, root, ops };
}

function newRegion(owner: Op | undefined, index: number, parent: Block | undefined): Region {
  const region: Region = { owner, index, blocks: [], parent, opener: undefined, closer: undefined };
  owner?.regions.push(region);
  newBlock(region);
  return region;
}

function newBlock(region: Region): Block {
  const block: Block = {
    region,
    index: region.blocks.length,
    labelLine: undefined,
    labelEndLine: undefined,
    ops: [],
  };
  region.blocks.push(block);
  return block;
}

/**
 * The quoted name of the generic form, otherwise the first token after the
 * results (SPEC §6.3). A name without a dot gets the enclosing op's dialect.
 */
function opName(line: string, enclosing: Op | undefined): string {
  const name = opNameOfLine(line.trimStart());
  if (!name) return 'unknown';
  if (name.includes('.') || !enclosing?.name.includes('.')) return name;
  return `${enclosing.name.split('.')[0]}.${name}`;
}
