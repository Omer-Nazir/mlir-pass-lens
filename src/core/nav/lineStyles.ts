import type { SsaGraph } from '../ssa/graph';
import {
  computeRoles,
  consumerPoints,
  type Node,
  nodeKey,
  nodeOfValue,
  pointKey,
  producerPoints,
  type Role,
  roleOf,
} from './dataflow';
import { argumentLabels } from './argumentLabels';
import { type NavState, traceOf } from './navState';
import type { RenderedView } from './render';
import type { ViewLines } from './viewLines';

export type UpState = 'none' | 'outline' | 'partial' | 'filled';
export type DownState = 'none' | 'outline' | 'filled';

export interface Span {
  line: number;
  start: number;
  end: number;
}

/** How each document line of a view is styled (SPEC §5.5, §7.3). All lines are document lines. */
export interface LineStyles {
  /** Line background in the role's colour, for lines that show an op. */
  roleLines: Map<number, Role>;
  /** Lines that get the role badge before the text (an op's first line). */
  badges: Map<number, Role>;
  /** Block arguments: badge and highlight on the argument name. */
  argumentBadges: (Span & { role: Role })[];
  context: Set<number>;
  gutter: Map<number, { up: UpState; down: DownState }>;
  /** Body lines of visible region ops, by the owner's role. */
  regionBars: Map<number, Role>;
  useSites: (Span & { role: Role })[];
  /** Lines of traced ops: they get the trace outline (SPEC §5.7). */
  traceLines: Set<number>;
  /** Region argument labels; coloured by the operand's role when it is visible. */
  argumentLabels: { line: number; column: number; text: string; role: Role | undefined }[];
}

export function lineStyles(
  graph: SsaGraph,
  state: NavState,
  lines: ViewLines,
  rendered: RenderedView,
): LineStyles {
  const roles = computeRoles(graph, state.focus.node);
  const doc = (line: number): number | undefined => rendered.docLineOf.get(line);
  const styles: LineStyles = {
    roleLines: new Map(),
    badges: new Map(),
    argumentBadges: [],
    context: new Set(),
    gutter: new Map(),
    regionBars: new Map(),
    useSites: [],
    argumentLabels: [],
    traceLines: new Set(),
  };

  const seen = new Set<string>();
  const barOwners = new Map<number, number>();
  for (const [line, node] of lines.nodeLines) {
    const key = nodeKey(node);
    const role = roleOf(roles, node);
    const at = doc(line);
    if (at === undefined) continue;
    if (node.kind === 'argument') {
      if (!seen.has(key)) {
        seen.add(key);
        const span = node.value.span;
        const spanLine = doc(span.line);
        if (spanLine !== undefined)
          styles.argumentBadges.push({ line: spanLine, start: span.start, end: span.end, role });
        styles.gutter.set(spanLine ?? at, gutterState(graph, state, node));
      }
      continue;
    }
    styles.roleLines.set(at, role);
    if (line === node.op.startLine) {
      styles.badges.set(at, role);
      styles.gutter.set(at, gutterState(graph, state, node));
    }
    if (!seen.has(key)) {
      seen.add(key);
      addRegionBars(styles, barOwners, node, role, doc);
    }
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
  const visible = new Set([...lines.nodeLines.values()].map(nodeKey));
  for (const label of argumentLabels(graph)) {
    const at = doc(label.line);
    if (at === undefined) continue;
    const operand = label.operand && nodeOfValue(label.operand);
    const role = operand && visible.has(nodeKey(operand)) ? roleOf(roles, operand) : undefined;
    styles.argumentLabels.push({ line: at, column: label.column, text: label.text, role });
  }
  return styles;
}

const operandOps = new WeakMap<NavState, Set<unknown>>();

/** Ops with some operands expanded, once per state. */
function opsWithOperandPoints(state: NavState): Set<unknown> {
  let ops = operandOps.get(state);
  if (!ops) {
    ops = new Set([...state.points.values()].flatMap((p) => (p.kind === 'operand' ? [p.op] : [])));
    operandOps.set(state, ops);
  }
  return ops;
}

/** Filled when expanded, outline when it can be, partial when some operands are, absent when there's nothing. */
function gutterState(
  graph: SsaGraph,
  state: NavState,
  node: Node,
): { up: UpState; down: DownState } {
  const producers = producerPoints(graph, node);
  let up: UpState = 'none';
  if (producers.length > 0) {
    if (producers.every((p) => state.points.has(pointKey(p)))) up = 'filled';
    else if (node.kind === 'op' && opsWithOperandPoints(state).has(node.op)) up = 'partial';
    else up = 'outline';
  }
  const consumers = consumerPoints(graph, node);
  let down: DownState = 'none';
  if (consumers.length > 0)
    down = consumers.some((p) => state.points.has(pointKey(p))) ? 'filled' : 'outline';
  return { up, down };
}

/** Lines strictly inside a region op's body that are in the document; the innermost owner wins. */
function addRegionBars(
  styles: LineStyles,
  owners: Map<number, number>,
  node: Node & { kind: 'op' },
  role: Role,
  doc: (line: number) => number | undefined,
): void {
  const op = node.op;
  if (op.regions.length === 0) return;
  for (let line = op.headerEndLine + 1; line < op.endLine; line++) {
    const at = doc(line);
    if (at === undefined || (owners.get(at) ?? -1) > op.startLine) continue;
    owners.set(at, op.startLine);
    styles.regionBars.set(at, role);
  }
}
