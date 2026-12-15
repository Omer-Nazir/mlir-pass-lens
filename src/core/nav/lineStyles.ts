import type { SsaGraph, Value } from '../ssa/graph';
import { type BadgeWay, isExpanded } from './actions';
import { consumerNeighbours, type Node, nodeKey, producerNeighbours, type Role } from './dataflow';
import { argumentLabels } from './argumentLabels';
import { type NavState, traceOf } from './navState';
import { nodeTint, type Tint, type TintRole } from './nodeTint';
import type { RenderedView } from './render';
import type { ViewLines } from './viewLines';

/** A badge's tint, and whether the way it points (▲ producers, ▼ consumers) leads nowhere. */
export interface ChainTint extends Tint {
  /** A producer with no producers at all, or a consumer with no consumers. */
  chainEnd: boolean;
}

/** An op's badge, which also says whether its way is expanded. */
export interface Badge extends ChainTint {
  expanded: boolean;
}

export interface Span {
  line: number;
  start: number;
  end: number;
}

/** How each document line of a view is styled. All lines are document lines. */
export interface LineStyles {
  /** Line background in the role's colour, for lines that show an op. */
  roleLines: Map<number, Tint>;
  /** Lines that get the role badge before the text (an op's first line). */
  badges: Map<number, Badge>;
  /** Block arguments: badge and name; their lines are in `roleLines`. */
  argumentBadges: (Span & ChainTint)[];
  /** Lines declaring arguments: the closest of them to the focus, for the line's own badge. */
  argumentSummaries: Map<number, ChainTint>;
  context: Set<number>;
  /** Body lines of visible region ops, in the owner's tint. */
  regionBars: Map<number, Tint>;
  useSites: (Span & { role: Role })[];
  /** Lines of traced ops: they get the trace outline. */
  traceLines: Set<number>;
  /** Region argument labels (`← %3`): `argument` is the column of the argument's name. */
  argumentLabels: { line: number; column: number; argument: number; text: string }[];
}

export function lineStyles(
  graph: SsaGraph,
  state: NavState,
  lines: ViewLines,
  rendered: RenderedView,
): LineStyles {
  const doc = (line: number): number | undefined => rendered.docLineOf.get(line);
  const styles: LineStyles = {
    roleLines: new Map(),
    badges: new Map(),
    argumentBadges: [],
    argumentSummaries: new Map(),
    context: new Set(),
    regionBars: new Map(),
    useSites: [],
    argumentLabels: [],
    traceLines: new Set(),
  };

  const seen = new Set<string>();
  const barOwners = new Map<number, number>();
  /** The lines that declare arguments (all of a signature or block label), in the strongest tint there. */
  const argumentLines = new Map<number, Tint>();
  for (const [line, node] of lines.nodeLines) {
    const key = nodeKey(node);
    const tint = nodeTint(graph, state, node);
    const at = doc(line);
    if (at === undefined) continue;
    // Off the data's path through an opened region: shown, but not marked.
    if (node.kind === 'argument' || tint.role === 'plain') continue;
    styles.roleLines.set(at, tint);
    if (line === node.op.startLine) {
      // A loop node's badge expands both ways, so it counts as expanded once both are.
      const ways: BadgeWay[] =
        tint.role === 'producer'
          ? ['producers']
          : tint.role === 'consumer'
            ? ['consumers']
            : tint.role === 'loop'
              ? ['producers', 'consumers']
              : [];
      const expanded = ways.length > 0 && ways.every((way) => isExpanded(state, node, way));
      styles.badges.set(at, { ...tint, expanded, chainEnd: isChainEnd(graph, node, tint.role) });
    }
    if (!seen.has(key)) {
      seen.add(key);
      addRegionBars(styles, barOwners, node, tint, doc);
    }
  }
  for (const node of lines.arguments) {
    if (node.kind !== 'argument') continue;
    const span = node.value.span;
    const spanLine = doc(span.line);
    if (spanLine === undefined) continue;
    const tint = nodeTint(graph, state, node);
    if (tint.role === 'plain') continue;
    const chainEnd = isChainEnd(graph, node, tint.role);
    styles.argumentBadges.push({
      line: spanLine,
      start: span.start,
      end: span.end,
      ...tint,
      chainEnd,
    });
    for (const line of headerLines(node.value)) {
      const lineAt = doc(line);
      if (lineAt === undefined) continue;
      const there = argumentLines.get(lineAt);
      if (!there || stronger(tint, there)) argumentLines.set(lineAt, tint);
    }
  }
  // In source order, so a line's badges read like its arguments.
  styles.argumentBadges.sort((a, b) => a.line - b.line || a.start - b.start);
  for (const badge of styles.argumentBadges) {
    const there = styles.argumentSummaries.get(badge.line);
    if (!there || stronger(badge, there)) styles.argumentSummaries.set(badge.line, badge);
  }
  // An op's own tint on the line wins over its arguments'.
  for (const [line, tint] of argumentLines) {
    if (!styles.roleLines.has(line)) styles.roleLines.set(line, tint);
  }
  for (const line of lines.context) {
    const at = doc(line);
    if (at !== undefined && !styles.roleLines.has(at)) styles.context.add(at);
  }
  for (const site of lines.useSites) {
    const at = doc(site.line);
    if (at === undefined) continue;
    const { role } = nodeTint(graph, state, { kind: 'op', op: site.owner });
    if (role === 'plain') continue;
    styles.useSites.push({ line: at, start: site.start, end: site.end, role });
  }
  const traced = traceOf(graph, state)?.nodes;
  if (traced) {
    for (const [line, node] of lines.nodeLines) {
      const at = doc(line);
      if (at !== undefined && traced.has(nodeKey(node))) styles.traceLines.add(at);
    }
  }
  for (const label of argumentLabels(graph)) {
    const at = doc(label.line);
    if (at !== undefined) styles.argumentLabels.push({ ...label, line: at });
  }
  return styles;
}

/** Whether a producer has no producers at all, or a consumer no consumers, in the whole IR. */
export function isChainEnd(graph: SsaGraph, node: Node, role: TintRole): boolean {
  if (role === 'producer') return producerNeighbours(graph, node).length === 0;
  if (role === 'consumer') return consumerNeighbours(graph, node).length === 0;
  // A loop node has both, being on a cycle through the focus.
  return false;
}

/**
 * The header lines an argument is declared in, its own among them: all of
 * its block label (`^bb0(...)`), its region's opener, or its op's header (a
 * signature can span lines).
 */
function headerLines(value: Value): number[] {
  if (value.def.kind !== 'argument') return [];
  const { block } = value.def;
  const line = value.span.line;
  const within = (from: number, to: number) => line >= from && line <= to;
  const span = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (block.labelLine !== undefined) {
    const labelEnd = block.labelEndLine ?? block.labelLine;
    if (within(block.labelLine, labelEnd)) return span(block.labelLine, labelEnd);
  }
  const opener = block.region.opener;
  if (opener && within(opener.start, opener.end)) return span(opener.start, opener.end);
  const owner = block.region.owner;
  if (owner && within(owner.startLine, owner.headerEndLine))
    return span(owner.startLine, owner.headerEndLine);
  return [line];
}

/** The focus first, then the fewest steps from it. */
function stronger(a: Tint, b: Tint): boolean {
  const rank = (t: Tint) => (t.role === 'focus' ? -1 : (t.level ?? Number.POSITIVE_INFINITY));
  return rank(a) < rank(b);
}

/** Lines strictly inside a region op's body that are in the document; the innermost owner wins. */
function addRegionBars(
  styles: LineStyles,
  owners: Map<number, number>,
  node: Node & { kind: 'op' },
  tint: Tint,
  doc: (line: number) => number | undefined,
): void {
  const op = node.op;
  if (op.regions.length === 0) return;
  for (let line = op.headerEndLine + 1; line < op.endLine; line++) {
    const at = doc(line);
    if (at === undefined || (owners.get(at) ?? -1) > op.startLine) continue;
    owners.set(at, op.startLine);
    styles.regionBars.set(at, tint);
  }
}
