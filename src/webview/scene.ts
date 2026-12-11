import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import { badgeText } from '../ui/nav/badgeText';
import type { Layout, Point } from './layout';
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

export function nodeSize(node: GraphNode, metrics: Metrics): { width: number; height: number } {
  const text = metrics.measure(badgeText(node)) + BADGE_GAP + metrics.measure(node.label);
  return { width: Math.ceil(text + 2 * PAD_X), height: Math.ceil(metrics.lineHeight + 2 * PAD_Y) };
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

/** Replaces `layer`'s content with the laid-out graph: edges first, nodes over them. */
export function drawScene(
  layer: SVGGElement,
  model: GraphModel,
  layout: Layout,
  theme: ThemeKind,
  metrics: Metrics,
): void {
  const edges = document.createElementNS(SVG_NS, 'g');
  for (const edge of layout.edges) {
    if (edge.points.length < 2) continue;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathOf(edge.points));
    path.setAttribute('class', `edge edge-${edge.kind}`);
    path.setAttribute('marker-end', 'url(#arrow)');
    edges.append(path);
  }
  const nodes = document.createElementNS(SVG_NS, 'g');
  for (const node of model.nodes) {
    const box = layout.boxes.get(node.id);
    if (box) nodes.append(drawNode(node, box, theme, metrics));
  }
  layer.replaceChildren(edges, nodes);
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
  const badge = text(PAD_X, box.height / 2, badgeText(node));
  // A badge that expands or collapses gets its way; a click on it does that.
  const way = badgeWay(node);
  badge.setAttribute('class', way ? 'badge clickable' : 'badge');
  if (way) badge.dataset['way'] = way;
  badge.style.setProperty('fill', colors.foreground);
  const badgeWidth = metrics.measure(badgeText(node));
  const label = text(PAD_X + badgeWidth + BADGE_GAP, box.height / 2, node.label);
  label.setAttribute('class', 'label');
  g.append(base, tint, badge, label);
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
