import type { ContextBox, GraphNode } from '../core/graph/graphModel';
import { lineText, toggleOf } from './groupLine';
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

/** The tag line's font size, against the editor's. */
export const TAG_SCALE = 0.85;
/** A tag longer than this many characters is cut, and ends in an ellipsis. */
const TAG_LENGTH = 16;
/** The tag line has room for at least this many characters, however short the label. */
const TAG_ROOM = 24;
const TAG_SEPARATOR = ' · ';

/** What a node's lines show; a box that is no node has only its label, and a group's chevron. */
export type NodeLine = Pick<GraphNode, 'label'> &
  Partial<Pick<GraphNode, 'region' | 'pinned' | 'tags' | 'group'>>;

/** Room for the chevron before a region op's or group's label. */
export function chevronRoom(node: NodeLine): number {
  return toggleOf(node) ? CHEVRON + CHEVRON_GAP : 0;
}

/** Room for the pin before a pinned node's label. */
export function pinRoom(node: NodeLine): number {
  return node.pinned ? PIN + PIN_GAP : 0;
}

/**
 * The width of a node's lines: region chevron, pin and label, and under the
 * label its tags.
 */
function lineWidth(node: NodeLine, metrics: Metrics): number {
  const text = Math.max(metrics.measure(lineText(node)), tagLineOf(node, metrics)?.width ?? 0);
  return chevronRoom(node) + pinRoom(node) + text;
}

/** A node's box; a loop's variable has round ends, and room for them. */
export function nodeSize(
  node: NodeLine,
  metrics: Metrics,
  loopVariable = false,
): { width: number; height: number } {
  const tagged = (node.tags?.length ?? 0) > 0;
  return {
    width: Math.ceil(lineWidth(node, metrics) + 2 * (PAD_X + (loopVariable ? ROUND_PAD : 0))),
    height: Math.ceil(metrics.lineHeight + 2 * PAD_Y + (tagged ? tagLineHeight(metrics) : 0)),
  };
}

/** The middle of a node's first line, the label's, in a node or header `height` tall. */
export function labelMiddle(node: NodeLine, height: number, metrics: Metrics): number {
  return node.tags?.length ? (metrics.lineHeight + 2 * PAD_Y) / 2 : height / 2;
}

/** The middle of a tagged node's second line, its tags', in a node or header `height` tall. */
export function tagLineMiddle(height: number, metrics: Metrics): number {
  return height - PAD_Y - tagLineHeight(metrics) / 2;
}

function tagLineHeight(metrics: Metrics): number {
  return Math.ceil(metrics.lineHeight * TAG_SCALE);
}

/**
 * A tagged node's second line, under its label: what it says, and how wide it
 * is in the tag line's smaller font. Undefined for a node without tags.
 */
export function tagLineOf(
  node: NodeLine,
  metrics: Metrics,
): { text: string; width: number } | undefined {
  if (!node.tags?.length) return undefined;
  const small = (text: string): number => metrics.measure(text) * TAG_SCALE;
  const room = Math.max(metrics.measure(lineText(node)), small('0'.repeat(TAG_ROOM)));
  const text = tagLine(node.tags, room, small);
  return { text, width: small(text) };
}

/**
 * Tags separated by middots, as many as fit in `room`, then how many more
 * there are (`check · bug 12 · +1`). The first always shows. A long tag is cut
 * and ends in an ellipsis.
 */
export function tagLine(
  tags: readonly string[],
  room: number,
  measure: (text: string) => number,
): string {
  const shown: string[] = [];
  for (const [i, tag] of tags.entries()) {
    const left = tags.length - i - 1;
    const line = [...shown, shortTag(tag), ...(left > 0 ? [`+${left}`] : [])];
    if (shown.length > 0 && measure(line.join(TAG_SEPARATOR)) > room)
      return [...shown, `+${tags.length - i}`].join(TAG_SEPARATOR);
    shown.push(shortTag(tag));
  }
  return shown.join(TAG_SEPARATOR);
}

/** A tag cut to its first characters, ending in an ellipsis, when it is longer than they are. */
function shortTag(tag: string): string {
  // By code point, so a character outside the BMP is never cut in half.
  const characters = [...tag];
  return characters.length > TAG_LENGTH ? `${characters.slice(0, TAG_LENGTH - 1).join('')}…` : tag;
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

export function stripHeight(metrics: Metrics): number {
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
