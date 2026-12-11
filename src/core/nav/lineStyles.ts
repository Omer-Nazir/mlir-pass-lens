import type { SsaGraph } from '../ssa/graph';
import {
  computeLevels,
  computeRoles,
  type Node,
  nodeKey,
  nodeOfValue,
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
  badges: Map<number, Tint>;
  /** Block arguments: badge and highlight on the argument name. */
  argumentBadges: (Span & Tint)[];
  context: Set<number>;
  /** Body lines of visible region ops, in the owner's tint. */
  regionBars: Map<number, Tint>;
  useSites: (Span & { role: Role })[];
  /** Lines of traced ops: they get the trace outline. */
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
        if (spanLine !== undefined)
          styles.argumentBadges.push({ line: spanLine, start: span.start, end: span.end, ...tint });
      }
      continue;
    }
    styles.roleLines.set(at, tint);
    if (line === node.op.startLine) styles.badges.set(at, tint);
    if (!seen.has(key)) {
      seen.add(key);
      addRegionBars(styles, barOwners, node, tint, doc);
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
