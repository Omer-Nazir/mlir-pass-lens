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
      const owner = region.owner!;
      owner.endLine = st.endLine;
      if (st.opensRegion) open.push(newRegion(owner, owner.regions.length, owner.block));
    } else {
      const block = lastBlock(current());
      const op: Op = {
        id: ops.length,
        name: '',
        startLine: st.startLine,
        headerEndLine: st.endLine,
        endLine: st.endLine,
        block,
        regions: [],
      };
      op.name = opName(
        scanned.clean[st.startLine]!,
        scanned.lines[st.startLine]!,
        block.region.owner,
      );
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
  const region: Region = { owner, index, blocks: [], parent };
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

const RESULTS = /^\s*%[^=]*=\s*/;

/**
 * The quoted name of the generic form, otherwise the first token after the
 * results. A name without a dot gets the enclosing op's dialect.
 */
function opName(clean: string, line: string, enclosing: Op | undefined): string {
  const results = RESULTS.exec(clean)?.[0].length ?? 0;
  const rest = clean.slice(results).trimStart();
  const at = clean.length - rest.length;
  if (rest.startsWith('"')) {
    const close = line.indexOf('"', at + 1);
    return close > at ? line.slice(at + 1, close) : 'unknown';
  }
  const token = /^[A-Za-z_][\w.$]*/.exec(rest)?.[0];
  if (!token) return 'unknown';
  if (token.includes('.') || !enclosing) return token;
  const dialect = enclosing.name.split('.')[0];
  return dialect && enclosing.name.includes('.') ? `${dialect}.${token}` : token;
}
