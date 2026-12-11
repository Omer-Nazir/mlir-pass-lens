import type { SsaGraph, Value } from '../ssa/graph';
import { isExpanded } from './actions';
import {
  computeLevels,
  computeRoles,
  consumerNeighbours,
  type Node,
  nodeKey,
  producerNeighbours,
  type Role,
  roleOf,
} from './dataflow';
import { argumentLabels } from './argumentLabels';
import { type NavState, traceOf } from './navState';
import type { RenderedView } from './render';
import type { ViewLines } from './viewLines';

/** A role and, for producers and consumers, its level (steps from the focus), which shades its colour. */
export interface Tint {
  role: Role;
  level: number | undefined;
}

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
  /** Block arguments: badge and highlight on the argument name. */
  argumentBadges: (Span & ChainTint)[];
  context: Set<number>;
  /** Body lines of visible region ops, in the owner's tint. */
  regionBars: Map<number, Tint>;
  useSites: (Span & { role: Role })[];
  /** Lines of traced ops: they get the trace outline. */
  traceLines: Set<number>;
  /** Region argument labels (`← %3`), all in one neutral colour. */
  argumentLabels: { line: number; column: number; text: string }[];
}

export function lineStyles(
  graph: SsaGraph,
  state: NavState,
  lines: ViewLines,
  rendered: RenderedView,
): LineStyles {
  const roles = computeRoles(graph, state.focus.node);
  const levels = computeLevels(graph, state.focus.node);
  const doc = (line: number): number | undefined => rendered.docLineOf.get(line);
  const styles: LineStyles = {
    roleLines: new Map(),
    badges: new Map(),
    argumentBadges: [],
    context: new Set(),
    regionBars: new Map(),
    useSites: [],
    argumentLabels: [],
    traceLines: new Set(),
  };

  const seen = new Set<string>();
  const barOwners = new Map<number, number>();
  /** Lines of arguments declared in their op's header (a signature), in the strongest tint there. */
  const argumentLines = new Map<number, Tint>();
  for (const [line, node] of lines.nodeLines) {
    const key = nodeKey(node);
    const tint: Tint = { role: roleOf(roles, node), level: levels.get(key) };
    const at = doc(line);
    if (at === undefined) continue;
    if (node.kind === 'argument') {
      if (!seen.has(key)) {
        seen.add(key);
        const span = node.value.span;
        const spanLine = doc(span.line);
        if (spanLine !== undefined) {
          const chainEnd = isChainEnd(graph, node, tint.role);
          styles.argumentBadges.push({
            line: spanLine,
            start: span.start,
            end: span.end,
            ...tint,
            chainEnd,
          });
          if (!inBlockLabel(node.value, span.line)) {
            const there = argumentLines.get(spanLine);
            if (!there || stronger(tint, there)) argumentLines.set(spanLine, tint);
          }
        }
      }
      continue;
    }
    styles.roleLines.set(at, tint);
    if (line === node.op.startLine) {
      const way =
        tint.role === 'producer' ? 'producers' : tint.role === 'consumer' ? 'consumers' : undefined;
      const expanded = way !== undefined && isExpanded(graph, state, node, way);
      styles.badges.set(at, { ...tint, expanded, chainEnd: isChainEnd(graph, node, tint.role) });
    }
    if (!seen.has(key)) {
      seen.add(key);
      addRegionBars(styles, barOwners, node, tint, doc);
    }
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
    const role = roleOf(roles, { kind: 'op', op: site.owner });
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
    if (at !== undefined)
      styles.argumentLabels.push({ line: at, column: label.column, text: label.text });
  }
  return styles;
}

/** Whether a producer has no producers at all, or a consumer no consumers, in the whole IR. */
function isChainEnd(graph: SsaGraph, node: Node, role: Role): boolean {
  if (role === 'producer') return producerNeighbours(graph, node).length === 0;
  if (role === 'consumer') return consumerNeighbours(graph, node).length === 0;
  return false;
}

/** Whether an argument is declared in a block label (`^bb0(...)`) rather than in its op's header. */
function inBlockLabel(value: Value, line: number): boolean {
  if (value.def.kind !== 'argument') return false;
  const { labelLine, labelEndLine } = value.def.block;
  return labelLine !== undefined && line >= labelLine && line <= (labelEndLine ?? labelLine);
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
