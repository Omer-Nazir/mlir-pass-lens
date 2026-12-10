import type { SsaGraph, Value } from '../ssa/graph';
import type { Block, Op } from '../ssa/structure';
import { definedValues, type Node, nodeKey } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import { nodeLines, opFrameLines, range } from './nodeLines';
import { type RenderedView, renderView } from './render';

/** A line revealed because a visible value is captured into a visible op's region (SPEC §5.3). */
export interface UseSite {
  line: number;
  /** Columns of the captured name, for the underline. */
  start: number;
  end: number;
  /** The capturing op, whose role colours the `↳` marker. */
  owner: Op;
  value: Value;
}

export interface ViewLines {
  /** Lines that show a visible node, with the node. */
  nodeLines: Map<number, Node>;
  /** Structure lines of enclosing ops and blocks: no role, dimmed. */
  context: Set<number>;
  useSites: UseSite[];
  /** Alias definitions used by shown lines, in source order. */
  aliases: number[];
  /** Every line in the document that isn't in a gap. */
  shown: Set<number>;
}

/** Works out which source lines a view shows and why (SPEC §5.2, §5.3). */
export function viewLines(graph: SsaGraph, state: NavState): ViewLines {
  const visible = visibleNodes(graph, state);
  const byLine = new Map<number, Node>();
  const context = new Set<number>();
  const useSites: UseSite[] = [];

  for (const node of visible.values()) {
    for (const line of nodeLines(node)) if (!byLine.has(line)) byLine.set(line, node);
    addContext(context, node.kind === 'op' ? node.op.block : argumentBlock(node));
  }

  for (const node of visible.values()) {
    for (const value of definedValues(graph, node)) {
      for (const use of value.uses) {
        if (!use.captured || !visible.has(nodeKey({ kind: 'op', op: use.op }))) continue;
        useSites.push({
          line: use.slot.line,
          start: use.slot.start,
          end: use.slot.end,
          owner: use.op,
          value,
        });
        for (const line of range(use.site.startLine, use.site.headerEndLine)) context.add(line);
        addContext(context, use.site.block);
      }
    }
  }

  const shown = new Set<number>([...byLine.keys(), ...context]);
  for (const site of useSites) shown.add(site.line);
  for (const line of byLine.keys()) context.delete(line);
  const aliases = usedAliases(graph, shown);
  for (const line of aliases) shown.add(line);
  return { nodeLines: byLine, context, useSites, aliases, shown };
}

/** Renders a view's document from its state. */
export function layoutView(
  graph: SsaGraph,
  state: NavState,
): { lines: ViewLines; rendered: RenderedView } {
  const lines = viewLines(graph, state);
  // In hidden mode aliases go at the top; in gaps mode they stay in place.
  const leading = state.remaining === 'hidden' ? lines.aliases : [];
  return {
    lines,
    rendered: renderView(graph.structure.scanned.lines, lines.shown, state.remaining, leading),
  };
}

function argumentBlock(node: Node): Block | undefined {
  return node.kind === 'argument' && node.value.def.kind === 'argument'
    ? node.value.def.block
    : undefined;
}

/** The label of each enclosing block and the frame (header and `}` lines) of each enclosing op. */
function addContext(context: Set<number>, from: Block | undefined): void {
  for (let block = from; block; block = block.region.owner?.block) {
    if (block.labelLine !== undefined) {
      for (const line of range(block.labelLine, block.labelEndLine ?? block.labelLine))
        context.add(line);
    }
    const owner = block.region.owner;
    if (!owner) break;
    for (const line of opFrameLines(owner)) context.add(line);
  }
}

const ALIAS_USE = /(?<![\w$.])[#!][A-Za-z_][\w$.-]*/g;

/** Alias definitions used by the shown lines, including aliases those definitions use. */
function usedAliases(graph: SsaGraph, shown: ReadonlySet<number>): number[] {
  const { clean, aliases } = graph.structure.scanned;
  if (aliases.length === 0) return [];
  const byName = new Map(aliases.map((a) => [a.name, a]));
  const needed = new Set<string>();
  const queue: string[] = [];
  const want = (name: string): void => {
    if (byName.has(name) && !needed.has(name)) {
      needed.add(name);
      queue.push(name);
    }
  };
  for (const line of shown) for (const m of (clean[line] ?? '').matchAll(ALIAS_USE)) want(m[0]);
  while (queue.length > 0) for (const used of byName.get(queue.pop()!)!.uses) want(used);
  return aliases.filter((a) => needed.has(a.name)).flatMap((a) => range(a.startLine, a.endLine));
}
