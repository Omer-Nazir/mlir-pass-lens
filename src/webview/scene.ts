import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import type { Box, Layout, Point, RegionFrame } from './layout';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Text metrics of the editor font, which node boxes are sized in. */
export interface Metrics {
  measure: (text: string) => number;
  lineHeight: number;
}

const PAD_X = 8;
const PAD_Y = 4;
const GLYPH_GAP = 6;
/** A way arrow's half width and height, and its distance in from the node's right end. */
const ARROW_HALF = 5;
const ARROW_HEIGHT = 7;
const ARROW_INSET = 12;
/** Room around a traced node for its outline. */
const TRACE_INSET = 3;

/** ⊞ on a closed region op opens it; ⊟ on an open region's box closes it. */
function regionGlyph(node: GraphNode): string | undefined {
  return node.region === 'closed' ? '⊞' : node.region === 'open' ? '⊟' : undefined;
}

/** The width of a node's one line: label and region glyph. */
function lineWidth(node: GraphNode, metrics: Metrics): number {
  const glyph = regionGlyph(node);
  return metrics.measure(node.label) + (glyph ? GLYPH_GAP + metrics.measure(glyph) : 0);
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

/** An arrowhead edges share, by id; added once to the SVG's defs. */
export function arrowMarker(id: string, headClass: string): SVGMarkerElement {
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.id = id;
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
  head.setAttribute('class', headClass);
  marker.append(head);
  return marker;
}

/**
 * Replaces `layer`'s content with the laid-out graph: region boxes, edges
 * over them, nodes on top. Colours come after, from the selection.
 */
export function drawScene(
  layer: SVGGElement,
  model: GraphModel,
  layout: Layout,
  metrics: Metrics,
): void {
  const regions = document.createElementNS(SVG_NS, 'g');
  // Outer boxes first, so inner ones are drawn over them.
  const outerFirst = model.nodes
    .filter((n) => layout.regions.has(n.id))
    .sort((a, b) => depth(model, a) - depth(model, b));
  for (const node of outerFirst) {
    const box = layout.boxes.get(node.id);
    if (box) regions.append(drawRegion(node, box, metrics));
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
    if (box && !layout.regions.has(node.id)) nodes.append(drawNode(node, box, metrics));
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
function drawRegion(node: GraphNode, box: Box, metrics: Metrics): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'node region');
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  g.dataset['id'] = node.id;
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', 'node-base frame');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'tint region-tint frame');
  const { header } = regionFrame(node, metrics);
  const hit = rect(0, 0, box.width, header);
  hit.setAttribute('class', 'header');
  g.append(base, tint, hit, ...lineOf(node, header, metrics), ...wayArrows(node, box));
  return g;
}

/**
 * An arrow above a node to expand its producers and one below for its
 * consumers, filled while that way is expanded. They sit near the right
 * end, clear of where edges usually meet the node.
 */
function wayArrows(node: GraphNode, box: Box): SVGGElement[] {
  const x = box.width - ARROW_INSET;
  return node.ways.map((way) => {
    const up = way === 'producers';
    // The tip points away from the node; the base sits on its border.
    const base = up ? -1 : box.height + 1;
    const tip = up ? base - ARROW_HEIGHT : base + ARROW_HEIGHT;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `way${node.expanded.includes(way) ? ' expanded' : ''}`);
    g.dataset['way'] = way;
    // A little larger than the arrow, so it is easy to hit.
    const hit = rect(
      x - ARROW_HALF - 3,
      Math.min(base, tip) - 3,
      2 * ARROW_HALF + 6,
      ARROW_HEIGHT + 6,
    );
    hit.setAttribute('class', 'way-hit');
    const arrow = document.createElementNS(SVG_NS, 'path');
    arrow.setAttribute(
      'd',
      `M ${x - ARROW_HALF} ${base} L ${x + ARROW_HALF} ${base} L ${x} ${tip} Z`,
    );
    arrow.setAttribute('class', 'way-arrow');
    g.append(hit, arrow);
    return g;
  });
}

/** A node's line: label, region glyph. */
function lineOf(node: GraphNode, height: number, metrics: Metrics): SVGTextElement[] {
  const label = text(PAD_X, height / 2, node.label);
  label.setAttribute('class', 'label');
  const parts = [label];
  const glyph = regionGlyph(node);
  if (glyph) {
    const toggle = text(PAD_X + metrics.measure(node.label) + GLYPH_GAP, height / 2, glyph);
    toggle.setAttribute('class', 'region-toggle');
    parts.push(toggle);
  }
  return parts;
}

function drawNode(node: GraphNode, box: Box, metrics: Metrics): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'node');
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
  tint.setAttribute('class', 'tint node-tint');
  g.append(base, tint, ...lineOf(node, box.height, metrics), ...wayArrows(node, box));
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
