import type { SsaGraph, Value } from '../ssa/graph';
import { ALIAS_USE } from '../ssa/statements';
import type { Block, Op } from '../ssa/structure';
import { definedValues, type Node, nodeKey, opNodeKey } from './dataflow';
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
  /** Lines that show a hidden node, shown faded while the view shows hidden nodes. */
  hiddenLines: Map<number, Node>;
  /** Visible block arguments: several can share a line, of which `nodeLines` keeps one. */
  arguments: Node[];
  /** Structure lines of enclosing ops and blocks: no role, dimmed. */
  context: Set<number>;
  useSites: UseSite[];
  /** Every line the view shows (alias definitions they use included); `foldedBodies` fold some away. */
  shown: Set<number>;
  /**
   * Body lines of shown region ops whose body holds no other shown node but
   * does hide something: the body folds as one gap under the
   * op's header, instead of a gap between each shown label or use site.
   */
  foldedBodies: Set<number>;
}

/** Works out which source lines a view shows and why; `hidden` are hidden nodes it shows faded. */
export function viewLines(
  graph: SsaGraph,
  state: NavState,
  hidden: ReadonlyMap<string, Node> = new Map(),
): ViewLines {
  const visible = visibleNodes(graph, state);
  const byLine = new Map<number, Node>();
  const hiddenLines = new Map<number, Node>();
  const args: Node[] = [];
  const context = new Set<number>();
  const useSites: UseSite[] = [];

  // Ops claim their lines first: an argument declared on an op's line (an scf.for's
  // iter_args) would otherwise take it when the walk reached it before the op.
  const opsFirst = [...visible.values()].sort(
    (a, b) => Number(a.kind !== 'op') - Number(b.kind !== 'op'),
  );
  for (const node of opsFirst)
    for (const line of nodeLines(node)) if (!byLine.has(line)) byLine.set(line, node);
  for (const node of visible.values()) {
    if (node.kind === 'argument') args.push(node);
    addContext(context, node.kind === 'op' ? node.op.block : argumentBlock(node));
  }
  for (const node of hidden.values()) {
    for (const line of nodeLines(node)) if (!byLine.has(line)) hiddenLines.set(line, node);
    addContext(context, node.kind === 'op' ? node.op.block : argumentBlock(node));
  }

  for (const node of visible.values()) {
    for (const value of definedValues(graph, node)) {
      for (const use of value.uses) {
        if (!use.captured || !visible.has(opNodeKey(use.op))) continue;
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

  const shown = new Set<number>([...byLine.keys(), ...hiddenLines.keys(), ...context]);
  for (const site of useSites) shown.add(site.line);
  for (const line of [...byLine.keys(), ...hiddenLines.keys()]) context.delete(line);
  for (const line of usedAliases(graph, shown)) shown.add(line);
  return {
    nodeLines: byLine,
    hiddenLines,
    arguments: args,
    context,
    useSites,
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

/** Renders a view's document from its state, with the hidden nodes it shows faded. */
export function layoutView(
  graph: SsaGraph,
  state: NavState,
  hidden?: ReadonlyMap<string, Node>,
): { lines: ViewLines; rendered: RenderedView } {
  const lines = viewLines(graph, state, hidden);
  const visible = new Set([...lines.shown].filter((line) => !lines.foldedBodies.has(line)));
  return { lines, rendered: renderView(graph.structure.scanned.lines, visible) };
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

/** Lines of the alias definitions the shown lines use, including aliases those definitions use. */
export function usedAliases(graph: SsaGraph, shown: ReadonlySet<number>): number[] {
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
