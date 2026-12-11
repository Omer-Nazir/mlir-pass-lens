import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import { badgeText } from '../ui/nav/badgeText';
import type { Box, Layout, Point, RegionFrame } from './layout';
import { badgeWay } from './nodeActions';
import { nodeColors, type ThemeKind } from './nodeColors';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Text metrics of the editor font, which node boxes are sized in. */
export interface Metrics {
  measure: (text: string) => number;
  lineHeight: number;
}

const PAD_X = 8;
const PAD_Y = 4;
const BADGE_GAP = 6;
/** Room around a traced node for its outline. */
const TRACE_INSET = 3;

/** ⊞ on a closed region op opens it; ⊟ on an open region's box closes it. */
function regionGlyph(node: GraphNode): string | undefined {
  return node.region === 'closed' ? '⊞' : node.region === 'open' ? '⊟' : undefined;
}

/** The width of a node's one line: badge, label and region glyph. */
function lineWidth(node: GraphNode, metrics: Metrics): number {
  const glyph = regionGlyph(node);
  return (
    metrics.measure(badgeText(node)) +
    BADGE_GAP +
    metrics.measure(node.label) +
    (glyph ? BADGE_GAP + metrics.measure(glyph) : 0)
  );
}

export function nodeSize(node: GraphNode, metrics: Metrics): { width: number; height: number } {
  return {
    width: Math.ceil(lineWidth(node, metrics) + 2 * PAD_X),
    height: Math.ceil(metrics.lineHeight + 2 * PAD_Y),
  };
}

/** A region box's header: the node's own line. */
export function regionFrame(node: GraphNode, metrics: Metrics): RegionFrame {
  const { width, height } = nodeSize(node, metrics);
  return { header: height, minWidth: width };
}

/** The arrowhead the edges share; added once to the SVG's defs. */
export function arrowMarker(): SVGMarkerElement {
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.id = 'arrow';
  for (const [name, value] of Object.entries({
    viewBox: '0 0 10 10',
    refX: '10',
    refY: '5',
    markerWidth: '8',
    markerHeight: '8',
    orient: 'auto-start-reverse',
    markerUnits: 'userSpaceOnUse',
  }))
    marker.setAttribute(name, value);
  const head = document.createElementNS(SVG_NS, 'path');
  head.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
  head.setAttribute('class', 'arrow-head');
  marker.append(head);
  return marker;
}

/** Replaces `layer`'s content with the laid-out graph: region boxes, edges over them, nodes on top. */
export function drawScene(
  layer: SVGGElement,
  model: GraphModel,
  layout: Layout,
  theme: ThemeKind,
  metrics: Metrics,
): void {
  const regions = document.createElementNS(SVG_NS, 'g');
  // Outer boxes first, so inner ones are drawn over them.
  const outerFirst = model.nodes
    .filter((n) => layout.regions.has(n.id))
    .sort((a, b) => depth(model, a) - depth(model, b));
  for (const node of outerFirst) {
    const box = layout.boxes.get(node.id);
    if (box) regions.append(drawRegion(node, box, theme, metrics));
  }
  const edges = document.createElementNS(SVG_NS, 'g');
  layout.edges.forEach((edge, index) => {
    if (edge.points.length < 2) return;
    const path = document.createElementNS(SVG_NS, 'path');
    path.dataset['index'] = String(index);
    path.setAttribute('d', pathOf(edge.points));
    path.setAttribute('class', `edge edge-${edge.kind}`);
    path.setAttribute('marker-end', 'url(#arrow)');
    edges.append(path);
  });
  const nodes = document.createElementNS(SVG_NS, 'g');
  for (const node of model.nodes) {
    const box = layout.boxes.get(node.id);
    if (box && !layout.regions.has(node.id)) nodes.append(drawNode(node, box, theme, metrics));
  }
  layer.replaceChildren(regions, edges, nodes);
}

/** How many shown region ops enclose a node. */
function depth(model: GraphModel, node: GraphNode): number {
  let n = 0;
  for (let p = node.parent; p !== undefined; n++) p = model.nodes.find((m) => m.id === p)?.parent;
  return n;
}

/**
 * A region op shown with its body: an outlined box, its own line as the
 * header. Only the header takes the pointer, so a drag inside the box pans.
 */
function drawRegion(node: GraphNode, box: Box, theme: ThemeKind, metrics: Metrics): SVGGElement {
  const colors = nodeColors(node, theme);
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', `node region role-${node.role}${node.focus ? ' focus' : ''}`);
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  g.dataset['id'] = node.id;
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', 'node-base frame');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'region-tint frame');
  tint.style.setProperty('fill', colors.background);
  tint.style.setProperty('stroke', colors.foreground);
  const { header } = regionFrame(node, metrics);
  const hit = rect(0, 0, box.width, header);
  hit.setAttribute('class', 'header');
  g.append(base, tint, hit, ...lineOf(node, header, colors.foreground, metrics));
  return g;
}

/** A node's line: badge (clickable when it expands), label, region glyph. */
function lineOf(
  node: GraphNode,
  height: number,
  foreground: string,
  metrics: Metrics,
): SVGTextElement[] {
  const badge = text(PAD_X, height / 2, badgeText(node));
  // A badge that expands or collapses gets its way; a click on it does that.
  const way = badgeWay(node);
  badge.setAttribute('class', way ? 'badge clickable' : 'badge');
  if (way) badge.dataset['way'] = way;
  badge.style.setProperty('fill', foreground);
  const labelX = PAD_X + metrics.measure(badgeText(node)) + BADGE_GAP;
  const label = text(labelX, height / 2, node.label);
  label.setAttribute('class', 'label');
  const parts = [badge, label];
  const glyph = regionGlyph(node);
  if (glyph) {
    const toggle = text(labelX + metrics.measure(node.label) + BADGE_GAP, height / 2, glyph);
    toggle.setAttribute('class', 'region-toggle');
    toggle.style.setProperty('fill', foreground);
    parts.push(toggle);
  }
  return parts;
}

function drawNode(
  node: GraphNode,
  box: { x: number; y: number; width: number; height: number },
  theme: ThemeKind,
  metrics: Metrics,
): SVGGElement {
  const colors = nodeColors(node, theme);
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', `node role-${node.role}${node.focus ? ' focus' : ''}`);
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  g.dataset['id'] = node.id;
  if (node.traced) {
    const outline = rect(
      -TRACE_INSET,
      -TRACE_INSET,
      box.width + 2 * TRACE_INSET,
      box.height + 2 * TRACE_INSET,
    );
    outline.setAttribute('class', 'trace');
    g.append(outline);
  }
  // The tint is translucent: an opaque base keeps edges behind the node out of sight.
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', 'node-base');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'node-tint');
  tint.style.setProperty('fill', colors.background);
  tint.style.setProperty('stroke', colors.foreground);
  g.append(base, tint, ...lineOf(node, box.height, colors.foreground, metrics));
  return g;
}

function rect(x: number, y: number, width: number, height: number): SVGRectElement {
  const r = document.createElementNS(SVG_NS, 'rect');
  r.setAttribute('x', String(x));
  r.setAttribute('y', String(y));
  r.setAttribute('width', String(width));
  r.setAttribute('height', String(height));
  r.setAttribute('rx', '3');
  return r;
}

function text(x: number, y: number, content: string): SVGTextElement {
  const t = document.createElementNS(SVG_NS, 'text');
  t.setAttribute('x', String(x));
  t.setAttribute('y', String(y));
  t.setAttribute('dominant-baseline', 'central');
  // Text content, never markup: labels come from the IR.
  t.textContent = content;
  return t;
}

function pathOf(points: Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}
