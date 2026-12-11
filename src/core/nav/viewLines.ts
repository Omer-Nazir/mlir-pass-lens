import type { SsaGraph, Value } from '../ssa/graph';
import { ALIAS_USE } from '../ssa/statements';
import type { Block, Op } from '../ssa/structure';
import { definedValues, type Node, nodeKey } from './dataflow';
import { type NavState, visibleNodes } from './navState';
import { blockLabelLines, nodeLines, opFrameLines, range } from './nodeLines';
import { type RenderedView, renderView } from './render';

/** A line revealed because a visible value is captured into a visible op's region. */
interface UseSite {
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
  /** Every line the view shows (in gaps mode, `foldedBodies` fold some of them away). */
  shown: Set<number>;
  /**
   * Body lines of shown region ops whose body holds no other shown node but
   * does hide something: in gaps mode the body folds as one gap under the
   * op's header, instead of a gap between each shown label or use site.
   */
  foldedBodies: Set<number>;
}

/** Works out which source lines a view shows and why. */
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
  return {
    nodeLines: byLine,
    context,
    useSites,
    aliases,
    shown,
    foldedBodies: foldedBodies(visible, byLine, shown),
  };
}

function foldedBodies(
  visible: Map<string, Node>,
  byLine: Map<number, Node>,
  shown: ReadonlySet<number>,
): Set<number> {
  const folded = new Set<number>();
  for (const [key, node] of visible) {
    if (node.kind !== 'op' || node.op.regions.length === 0) continue;
    const body = range(node.op.headerEndLine + 1, node.op.endLine - 1);
    const holdsOther = body.some((line) => {
      const other = byLine.get(line);
      return other !== undefined && nodeKey(other) !== key;
    });
    if (!holdsOther && body.some((line) => !shown.has(line))) {
      for (const line of body) folded.add(line);
    }
  }
  return folded;
}

/** Renders a view's document from its state. */
export function layoutView(
  graph: SsaGraph,
  state: NavState,
): { lines: ViewLines; rendered: RenderedView } {
  const lines = viewLines(graph, state);
  // In hidden mode aliases go at the top; in gaps mode they stay in place.
  const hidden = state.remaining === 'hidden';
  const leading = hidden ? lines.aliases : [];
  const visible = hidden
    ? lines.shown
    : new Set([...lines.shown].filter((line) => !lines.foldedBodies.has(line)));
  return {
    lines,
    rendered: renderView(graph.structure.scanned.lines, visible, state.remaining, leading),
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
    for (const line of blockLabelLines(block)) context.add(line);
    const owner = block.region.owner;
    if (!owner) break;
    for (const line of opFrameLines(owner)) context.add(line);
  }
}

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
