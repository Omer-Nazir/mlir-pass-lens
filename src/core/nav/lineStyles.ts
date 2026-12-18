import type { SsaGraph, Value } from '../ssa/graph';
import { type BadgeWay, isExpanded } from './actions';
import { consumerNeighbours, type Node, nodeKey, producerNeighbours, type Role } from './dataflow';
import { argumentLabels } from './argumentLabels';
import { modifiedLabels } from './lastModified';
import { type NavState, traceOf, visibleNodes } from './navState';
import { nodeTint, type Tint, type TintRole } from './nodeTint';
import { nodeLines } from './nodeLines';
import type { RenderedView } from './render';
import type { ViewLines } from './viewLines';

/**
 * How a node's lines are coloured: its tint, unless a selection or a trace
 * decides the colours.
 */
export interface LineTint extends Omit<Tint, 'role'> {
  role: TintRole | 'selected';
  /** Not among the nodes the colours are about: its badge is grey, its lines plain. */
  dull?: boolean;
  /** The focus while another node is selected: its lines get an outline in its colour. */
  outlined?: boolean;
  /** Not one of the view's nodes: there is nothing of it to expand. */
  beyond?: boolean;
}

/** A badge's tint, and whether the way it points (▲ producers, ▼ consumers) leads nowhere. */
export interface ChainTint extends LineTint {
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

/** The nodes a selection marks and the view doesn't show, and how every node is coloured for it. */
export interface Emphasis {
  beyond: readonly Node[];
  /** Whether the text off the trace fades. */
  fades: boolean;
  tintOf: (node: Node) => LineTint;
}

/** How each document line of a view is styled. All lines are document lines. */
export interface LineStyles {
  /** Line background in the role's colour, for lines that show an op. */
  roleLines: Map<number, LineTint>;
  /** Lines that get the role badge before the text (an op's first line). */
  badges: Map<number, Badge>;
  /** Block arguments: badge and name; their lines are in `roleLines`. */
  argumentBadges: (Span & ChainTint)[];
  /** Lines declaring arguments: the closest of them to the focus, for the line's own badge. */
  argumentSummaries: Map<number, ChainTint>;
  /** Lines of the focus while another node is selected. */
  outlined: Set<number>;
  /** Lines of the ops the focus was followed to from another pass, when there are several; their regions too. */
  group: Set<number>;
  context: Set<number>;
  /** Body lines of visible region ops, in the owner's tint. */
  regionBars: Map<number, LineTint>;
  useSites: (Span & { role: Role })[];
  /** Lines of traced ops, marked in the scrollbar. */
  traceLines: Set<number>;
  /** Lines of hidden nodes the view shows: faded, as a trace fades what is off it. */
  hidden: Set<number>;
  /** Runs of document lines off the trace, faded while the colours are about it. */
  faded: { start: number; end: number }[];
  /** Region argument labels (`← %3`): `argument` is the column of the argument's name. */
  argumentLabels: { line: number; column: number; argument: number; text: string }[];
  /** At the end of a line whose op uses a memref last modified under another name, by line. */
  modifiedLabels: Map<number, string>;
}

export function lineStyles(
  graph: SsaGraph,
  state: NavState,
  lines: ViewLines,
  rendered: RenderedView,
  { beyond, fades, tintOf }: Emphasis = {
    beyond: [],
    fades: false,
    tintOf: (node) => nodeTint(graph, state, node),
  },
): LineStyles {
  const doc = (line: number): number | undefined => rendered.docLineOf.get(line);
  const styles: LineStyles = {
    roleLines: new Map(),
    badges: new Map(),
    argumentBadges: [],
    argumentSummaries: new Map(),
    outlined: new Set(),
    group: new Set(),
    context: new Set(),
    regionBars: new Map(),
    useSites: [],
    argumentLabels: [],
    modifiedLabels: new Map(),
    traceLines: new Set(),
    hidden: new Set(),
    faded: [],
  };

  const seen = new Set<string>();
  const barOwners = new Map<number, number>();
  /** The lines that declare arguments (all of a signature or block label), in the strongest tint there. */
  const argumentLines = new Map<number, LineTint>();
  const onLines = new Map(lines.nodeLines);
  for (const node of beyond)
    for (const line of nodeLines(node)) if (!onLines.has(line)) onLines.set(line, node);
  for (const [line, node] of onLines) {
    const key = nodeKey(node);
    const tint = tintOf(node);
    const at = doc(line);
    if (at === undefined) continue;
    // Off the data's path through an opened region: shown, but not marked.
    if (node.kind === 'argument' || tint.role === 'plain') continue;
    styles.roleLines.set(at, tint);
    if (tint.outlined) styles.outlined.add(at);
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
  for (const node of [...lines.arguments, ...beyond]) {
    if (node.kind !== 'argument') continue;
    const span = node.value.span;
    const spanLine = doc(span.line);
    if (spanLine === undefined) continue;
    const tint = tintOf(node);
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
      if (tint.outlined) styles.outlined.add(lineAt);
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
  // An op's own tint on the line wins over its arguments', unless the colours aren't about it.
  for (const [line, tint] of argumentLines) {
    const own = styles.roleLines.get(line);
    if (!own || (own.dull && !tint.dull)) styles.roleLines.set(line, tint);
  }
  // Without a focus nothing stands out, so nothing around it is dimmed.
  for (const line of state.focus ? lines.context : []) {
    const at = doc(line);
    if (at !== undefined && !styles.roleLines.has(at)) styles.context.add(at);
  }
  for (const line of lines.hiddenLines.keys()) {
    const at = doc(line);
    if (at !== undefined) styles.hidden.add(at);
  }
  for (const site of lines.useSites) {
    const at = doc(site.line);
    if (at === undefined) continue;
    const { role, dull } = tintOf({ kind: 'op', op: site.owner });
    if (role === 'plain') continue;
    styles.useSites.push({
      line: at,
      start: site.start,
      end: site.end,
      role: dull ? 'related' : role === 'selected' ? 'focus' : role,
    });
  }
  for (const node of new Set(lines.nodeLines.values())) {
    if (node.kind !== 'op' || !state.group.has(nodeKey(node))) continue;
    for (let line = node.op.startLine; line <= node.op.endLine; line++) {
      const at = doc(line);
      if (at !== undefined) styles.group.add(at);
    }
  }
  const traced = traceOf(graph, state)?.nodes;
  if (traced) {
    for (const [line, node] of lines.nodeLines) {
      const at = doc(line);
      if (at !== undefined && traced.has(nodeKey(node))) styles.traceLines.add(at);
    }
    if (fades) {
      // Several arguments can share a line, which `nodeLines` gives to one of them.
      const onPath = new Set(styles.traceLines);
      for (const node of lines.arguments) {
        if (!traced.has(nodeKey(node))) continue;
        for (const line of nodeLines(node)) onPath.add(doc(line) ?? -1);
      }
      styles.faded = runsWithout(onPath, rendered.lines.length);
    }
  }
  for (const label of argumentLabels(graph)) {
    const at = doc(label.line);
    if (at !== undefined) styles.argumentLabels.push({ ...label, line: at });
  }
  // The editor counts lines from 1.
  const numbered = (line: number): number | undefined => {
    const at = doc(line);
    return at === undefined ? undefined : at + 1;
  };
  for (const { line, text } of modifiedLabels(graph, visibleNodes(graph, state), numbered)) {
    const at = doc(line);
    if (at === undefined) continue;
    const there = styles.modifiedLabels.get(at);
    styles.modifiedLabels.set(at, there === undefined ? text : `${there}  ${text}`);
  }
  return styles;
}

/** The runs of lines below `count` that are not in `kept`. */
function runsWithout(kept: ReadonlySet<number>, count: number): { start: number; end: number }[] {
  const runs: { start: number; end: number }[] = [];
  for (let line = 0; line < count; line++) {
    if (kept.has(line)) continue;
    const last = runs[runs.length - 1];
    if (last?.end === line - 1) last.end = line;
    else runs.push({ start: line, end: line });
  }
  return runs;
}

/** Whether a producer has no producers at all, or a consumer no consumers, in the whole IR. */
export function isChainEnd(graph: SsaGraph, node: Node, role: LineTint['role']): boolean {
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

/** What the colours are about first; then the selected node, the focus, and the fewest steps from it. */
function stronger(a: LineTint, b: LineTint): boolean {
  if (Boolean(a.dull) !== Boolean(b.dull)) return !a.dull;
  const rank = (t: LineTint) =>
    t.role === 'selected' ? -2 : t.role === 'focus' ? -1 : (t.level ?? Number.POSITIVE_INFINITY);
  return rank(a) < rank(b);
}

/** Lines strictly inside a region op's body that are in the document; the innermost owner wins. */
function addRegionBars(
  styles: LineStyles,
  owners: Map<number, number>,
  node: Node & { kind: 'op' },
  tint: LineTint,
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
