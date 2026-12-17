import type { ContextBox, GraphNode } from '../core/graph/graphModel';
import type { BoundName, RegionFrame, Section, StripName } from './layout';

/** Text metrics of the editor font, which node boxes are sized in. */
export interface Metrics {
  measure: (text: string) => number;
  lineHeight: number;
}

export const PAD_X = 8;
const PAD_Y = 4;
/** More room at each end of a loop variable's node, which is round there. */
export const ROUND_PAD = 7;
/** A region toggle's chevron: its box, and the gap before the label. */
export const CHEVRON = 10;
const CHEVRON_GAP = 5;
/** A pinned node's mark: its box, and the gap before the label. */
export const PIN = 10;
const PIN_GAP = 4;
/** Room between an argument's line and its name, and between names placed one after another. */
export const NAME_GAP = 5;

/** What a node's line shows; a box that is no node has only its label. */
export type NodeLine = Pick<GraphNode, 'label'> & Partial<Pick<GraphNode, 'region' | 'pinned'>>;

/** Room for the chevron before a region op's label. */
export function chevronRoom(node: NodeLine): number {
  return node.region ? CHEVRON + CHEVRON_GAP : 0;
}

/** Room for the pin before a pinned node's label. */
export function pinRoom(node: NodeLine): number {
  return node.pinned ? PIN + PIN_GAP : 0;
}

/** The width of a node's one line: region chevron, pin and label. */
function lineWidth(node: NodeLine, metrics: Metrics): number {
  return chevronRoom(node) + pinRoom(node) + metrics.measure(node.label);
}

/** A node's box; a loop's variable has round ends, and room for them. */
export function nodeSize(
  node: NodeLine,
  metrics: Metrics,
  loopVariable = false,
): { width: number; height: number } {
  return {
    width: Math.ceil(lineWidth(node, metrics) + 2 * (PAD_X + (loopVariable ? ROUND_PAD : 0))),
    height: Math.ceil(metrics.lineHeight + 2 * PAD_Y),
  };
}

/**
 * A region box's header (the node's own line) and, if it has names to show
 * (its arguments, a loop's start, step and end), the strip for them, with the
 * lines into the box far enough apart for the widest name to fit beside its
 * line, and room after them for the names without a line (`loose`). A
 * section's header is its name, kept clear of the lines into it; without a
 * name it has none.
 */
export function regionFrame(
  node: GraphNode | ContextBox | Section,
  metrics: Metrics,
  names: readonly string[] = [],
  loose: readonly string[] = [],
): RegionFrame {
  const { width, height } = headerSize(node, metrics);
  const label = 'owner' in node && width > 0 ? width : 0;
  if (names.length === 0) return { header: height, label, minWidth: width, strip: 0, portGap: 0 };
  const widest = Math.max(...names.map((name) => metrics.measure(name)));
  const looseWidth = Math.ceil(loose.reduce((sum, name) => sum + looseRoom(name, metrics), 0));
  return {
    header: height,
    label,
    minWidth: Math.max(width, PAD_X + looseWidth),
    strip: stripHeight(metrics),
    portGap: Math.ceil(widest + 3 * NAME_GAP),
    loose: looseWidth,
  };
}

/** The room a name without a line takes in a strip, and the gap after it. */
function looseRoom(name: string, metrics: Metrics): number {
  return metrics.measure(name) + 2 * NAME_GAP;
}

/**
 * Where each argument's name starts in the strip of a box at `left`: beside
 * its line, or without one after the last name that has one.
 */
export function nameStarts(
  names: readonly StripName[],
  bounds: readonly BoundName[],
  left: number,
  metrics: Metrics,
): number[] {
  let next = left + PAD_X;
  for (const { name, x } of [...names, ...bounds.map((b) => ({ name: b.role, x: b.x }))])
    if (x !== undefined) next = Math.max(next, x + metrics.measure(name) + 3 * NAME_GAP);
  return names.map(({ name, x }) => {
    if (x !== undefined) return x + NAME_GAP;
    const start = next;
    next += looseRoom(name, metrics);
    return start;
  });
}

/** A region box's header: its node's line; a section's: its name, if it has one. */
export function headerSize(
  node: GraphNode | ContextBox | Section,
  metrics: Metrics,
): { width: number; height: number } {
  if (!('owner' in node)) return nodeSize(node, metrics);
  if (node.name === '') return { width: 0, height: 0 };
  return {
    width: Math.ceil(metrics.measure(node.name) + 2 * PAD_X),
    height: Math.ceil(metrics.lineHeight + 2 * PAD_Y),
  };
}

function stripHeight(metrics: Metrics): number {
  return Math.ceil(metrics.lineHeight + 2 * PAD_Y);
}

/** Where a region's (or section's) strip is: under its header. */
export function stripOf(
  node: GraphNode | ContextBox | Section,
  metrics: Metrics,
): Pick<RegionFrame, 'header' | 'strip'> {
  return { header: headerSize(node, metrics).height, strip: stripHeight(metrics) };
}

/** The room a value's name takes beside its line. */
export function junctionNameSize(
  name: string,
  metrics: Metrics,
): { width: number; height: number } {
  return { width: Math.ceil(metrics.measure(name) + 2 * NAME_GAP), height: metrics.lineHeight };
}
