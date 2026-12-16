import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import type {
  BoundName,
  Box,
  Junction,
  Layout,
  Point,
  RegionFrame,
  Section,
  StripName,
} from './layout';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Text metrics of the editor font, which node boxes are sized in. */
export interface Metrics {
  measure: (text: string) => number;
  lineHeight: number;
}

const PAD_X = 8;
const PAD_Y = 4;
/** More room at each end of a loop variable's node, which is round there. */
const ROUND_PAD = 7;
/** A region toggle's chevron: its box, and the gap before the label. */
const CHEVRON = 10;
const CHEVRON_GAP = 5;
/** A way arrow's half width and height, and its distance in from the node's right end. */
const ARROW_HALF = 5;
const ARROW_HEIGHT = 7;
const ARROW_INSET = 12;
/** How near the pointer comes to an arrow before it shows. */
const ARROW_REACH = 8;

/** A pinned node's mark: its box, and the gap before the label. */
const PIN = 10;
const PIN_GAP = 4;

/** Room for the chevron before a region op's label. */
function chevronRoom(node: GraphNode): number {
  return node.region ? CHEVRON + CHEVRON_GAP : 0;
}

/** Room for the pin before a pinned node's label. */
function pinRoom(node: GraphNode): number {
  return node.pinned ? PIN + PIN_GAP : 0;
}

/** The width of a node's one line: region chevron, pin and label. */
function lineWidth(node: GraphNode, metrics: Metrics): number {
  return chevronRoom(node) + pinRoom(node) + metrics.measure(node.label);
}

/** A node's box; a loop's variable has round ends, and room for them. */
export function nodeSize(
  node: GraphNode,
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
 * (its arguments, a loop's start, step and end), the strip for them, with the lines into the box far enough apart for the
 * widest name to fit beside its line. A section's header is its name, kept
 * clear of the lines into it; without a name it has none.
 */
export function regionFrame(
  node: GraphNode | Section,
  metrics: Metrics,
  names: readonly string[] = [],
): RegionFrame {
  const { width, height } = headerSize(node, metrics);
  const label = 'owner' in node && width > 0 ? width : 0;
  if (names.length === 0) return { header: height, label, minWidth: width, strip: 0, portGap: 0 };
  const widest = Math.max(...names.map((name) => metrics.measure(name)));
  return {
    header: height,
    label,
    minWidth: width,
    strip: stripHeight(metrics),
    portGap: Math.ceil(widest + 3 * NAME_GAP),
  };
}

/** A region box's header: its node's line; a section's: its name, if it has one. */
function headerSize(
  node: GraphNode | Section,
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
function stripOf(
  node: GraphNode | Section,
  metrics: Metrics,
): Pick<RegionFrame, 'header' | 'strip'> {
  return { header: headerSize(node, metrics).height, strip: stripHeight(metrics) };
}

/** Room between an argument's line and its name, and between names placed one after another. */
const NAME_GAP = 5;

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
 * over them, region headers and nodes on top. Colours come after, from the selection.
 */
export function drawScene(
  layer: SVGGElement,
  model: GraphModel,
  layout: Layout,
  metrics: Metrics,
): void {
  const regions = document.createElementNS(SVG_NS, 'g');
  const stripped = new Set([...layout.strips.keys(), ...layout.bounds.map((b) => b.box)]);
  // Outer boxes first, so inner ones are drawn over them.
  const outerFirst = model.nodes
    .filter((n) => layout.regions.has(n.id))
    .sort((a, b) => depth(model, a) - depth(model, b));
  const heads = document.createElementNS(SVG_NS, 'g');
  for (const node of outerFirst) {
    const box = layout.boxes.get(node.id);
    if (!box) continue;
    const { body, head } = drawRegion(node, box, metrics, stripped.has(node.id));
    regions.append(body);
    heads.append(head);
    // Its sections over it, under any box inside them.
    for (const [id, section] of layout.sections) {
      const at = layout.boxes.get(id);
      if (section.owner !== node.id || !at) continue;
      const parts = drawSection(id, section, at, metrics, stripped.has(id));
      regions.append(parts.body);
      if (parts.head) heads.append(parts.head);
    }
  }
  // A value bound to an argument used inside runs on through the strip: no arrowhead there.
  const through = new Set(
    [...layout.strips.values()].flat().flatMap((name) => (name.used ? [name.id] : [])),
  );
  const edges = document.createElementNS(SVG_NS, 'g');
  layout.edges.forEach((edge, index) => {
    if (edge.points.length < 2) return;
    const path = document.createElementNS(SVG_NS, 'path');
    path.dataset['index'] = String(index);
    path.dataset['source'] = edge.source;
    path.dataset['target'] = edge.target;
    path.setAttribute('d', pathOf(edge.points));
    path.setAttribute('class', `edge edge-${edge.kind}`);
    if (edge.kind === 'memory') {
      // Which buffer: the pointer on the line names it.
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = `${edge.value} through memory`;
      path.append(title);
    }
    if (through.has(edge.target)) path.dataset['through'] = '';
    else path.setAttribute('marker-end', 'url(#arrow)');
    edges.append(path);
  });
  for (const junction of layout.junctions) edges.append(...drawJunction(junction));
  for (const join of layout.joins) if (join.at) edges.append(junctionDot(join.at, join.edges));
  const loopVariables = new Set(layout.joins.map((join) => join.variable));
  const nodes = document.createElementNS(SVG_NS, 'g');
  for (const node of model.nodes) {
    const box = layout.boxes.get(node.id);
    if (box && !layout.regions.has(node.id))
      nodes.append(drawNode(node, box, loopVariables.has(node.id)));
  }
  const pinned = new Set(model.nodes.filter((n) => n.pinned).map((n) => n.id));
  for (const id of stripped) {
    const box = layout.boxes.get(id);
    const owner = layout.sections.get(id) ?? model.nodes.find((n) => n.id === id);
    if (!box || !owner) continue;
    const names = layout.strips.get(id) ?? [];
    const bounds = layout.bounds.filter((b) => b.box === id);
    nodes.append(...stripNames(names, bounds, box, stripOf(owner, metrics), metrics, pinned));
  }
  layer.replaceChildren(regions, edges, heads, nodes);
}

/** How many shown region ops enclose a node. */
function depth(model: GraphModel, node: GraphNode): number {
  let n = 0;
  for (let p = node.parent; p !== undefined; n++) p = model.nodes.find((m) => m.id === p)?.parent;
  return n;
}

/**
 * A region op shown with its body, in two parts sharing its id (both are
 * coloured and moved with it): the outlined box and its strip under the
 * edges, and its header over them, so lines into the box pass under the
 * header instead of through its text. Only the header takes the pointer,
 * so a drag inside the box pans.
 */
function drawRegion(
  node: GraphNode,
  box: Box,
  metrics: Metrics,
  args: boolean,
): { body: SVGGElement; head: SVGGElement } {
  const part = (): SVGGElement => {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'node region');
    g.setAttribute('transform', `translate(${box.x} ${box.y})`);
    g.dataset['id'] = node.id;
    return g;
  };
  const { header, strip } = args
    ? stripOf(node, metrics)
    : { header: nodeSize(node, metrics).height, strip: 0 };
  const body = part();
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', 'node-base frame');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'tint region-tint frame');
  body.append(base, tint);
  if (strip > 0) {
    const band = rect(1, header, box.width - 2, strip);
    band.setAttribute('class', 'strip frame');
    body.append(band);
  }
  // Inside the border, which stays drawn: lines meet it, then go under the header.
  const head = part();
  const cover = rect(1, 1, box.width - 2, header - 1);
  cover.setAttribute('class', 'node-base frame');
  const coverTint = rect(1, 1, box.width - 2, header - 1);
  coverTint.setAttribute('class', 'tint region-tint head-tint frame');
  const hit = rect(0, 0, box.width, header);
  hit.setAttribute('class', 'header');
  head.append(cover, coverTint, hit, ...lineOf(node, header), ...wayArrows(node, box));
  return { body, head };
}

/**
 * One region of an open region op with several: an outline inside its box,
 * with the strip naming its arguments, and its name at the top left over
 * the edges. Neither takes the pointer: a click or drag there is on the box.
 */
function drawSection(
  id: string,
  section: Section,
  box: Box,
  metrics: Metrics,
  args: boolean,
): { body: SVGGElement; head: SVGGElement | undefined } {
  const part = (): SVGGElement => {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'section');
    g.setAttribute('transform', `translate(${box.x} ${box.y})`);
    g.dataset['section'] = id;
    g.dataset['owner'] = section.owner;
    return g;
  };
  const { header, strip } = args
    ? stripOf(section, metrics)
    : { header: headerSize(section, metrics).height, strip: 0 };
  const body = part();
  const outline = rect(0, 0, box.width, box.height);
  outline.setAttribute('class', 'section-outline frame');
  body.append(outline);
  if (strip > 0) {
    const band = rect(1, header, box.width - 2, strip);
    band.setAttribute('class', 'strip frame');
    body.append(band);
  }
  if (section.name === '') return { body, head: undefined };
  // Over the edges, as the box's own header: lines into the section pass under its name.
  const head = part();
  const cover = rect(1, 1, box.width - 2, header - 1);
  cover.setAttribute('class', 'node-base frame');
  const coverTint = rect(1, 1, box.width - 2, header - 1);
  coverTint.setAttribute('class', 'tint region-tint head-tint frame');
  const name = text(PAD_X, header / 2, section.name);
  name.setAttribute('class', 'section-name frame');
  head.append(cover, coverTint, name);
  return { body, head };
}

/** A junction's dot is this wide; it sits over its edges. */
const JUNCTION_RADIUS = 3.5;

/**
 * Where a value a terminator passes two ways splits: a dot, and the value's
 * name beside the one line from the terminator to it, where the layout kept
 * room for it. Both are coloured with their edges.
 */
function drawJunction(junction: Junction): SVGElement[] {
  const dot = junctionDot(junction.at, junction.edges);
  const at = junction.name;
  if (!at) return [dot];
  return [dot, edgeName(at.x + NAME_GAP, at.y + at.height / 2, junction.operand, junction.edges)];
}

/** A dot where edges part, or join into a loop's variable; coloured with them. */
function junctionDot(at: Point, edges: readonly number[]): SVGCircleElement {
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', String(at.x));
  dot.setAttribute('cy', String(at.y));
  dot.setAttribute('r', String(JUNCTION_RADIUS));
  dot.setAttribute('class', 'junction');
  dot.dataset['edges'] = edges.join(' ');
  return dot;
}

/** A name beside a line; coloured with its edges, and not a node of its own. */
function edgeName(x: number, y: number, content: string, edges: readonly number[]): SVGTextElement {
  const name = text(x, y, content);
  name.setAttribute('class', 'junction-name');
  name.dataset['edges'] = edges.join(' ');
  return name;
}

/** The room a junction's value name takes beside its line. */
export function junctionNameSize(
  name: string,
  metrics: Metrics,
): { width: number; height: number } {
  return { width: Math.ceil(metrics.measure(name) + 2 * NAME_GAP), height: metrics.lineHeight };
}

/**
 * A region's arguments, named in its strip: each beside the line that
 * carries its value, those without one after the rest. Each name stands for
 * its argument's node: it can be clicked, hovered and coloured. A loop's start,
 * step and end are named beside their lines too, each standing for the node of
 * the value it is set to.
 */
function stripNames(
  names: readonly StripName[],
  bounds: readonly BoundName[],
  box: Box,
  frame: Pick<RegionFrame, 'header' | 'strip'>,
  metrics: Metrics,
  pinned: ReadonlySet<string>,
): SVGElement[] {
  const y = box.y + frame.header + frame.strip / 2;
  // Names with no line of their own start after the last name that has one.
  let next = box.x + PAD_X;
  for (const { name, x } of [...names, ...bounds.map((b) => ({ name: b.role, x: b.x }))])
    if (x !== undefined) next = Math.max(next, x + metrics.measure(name) + 3 * NAME_GAP);
  const hitArea = (x: number, width: number): SVGRectElement => {
    const hit = rect(x - 2, y - frame.strip / 2 + 1, width + 4, frame.strip - 2);
    hit.setAttribute('class', 'arg-hit');
    return hit;
  };
  const roles = bounds.map((b) => {
    const x = b.x + NAME_GAP;
    const g = document.createElementNS(SVG_NS, 'g');
    // Not a `node`: the value's node is drawn elsewhere, and moves on its own.
    g.setAttribute('class', 'bound');
    g.dataset['node'] = b.node;
    g.dataset['edge'] = String(b.edge);
    g.append(hitArea(x, metrics.measure(b.role)), edgeName(x, y, b.role, [b.edge]));
    return g;
  });
  const args = names.map((n) => {
    const width = metrics.measure(n.name);
    let x: number;
    if (n.x !== undefined) x = n.x + NAME_GAP;
    else {
      x = next;
      next += width + 2 * NAME_GAP;
    }
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute(
      'class',
      `node arg${n.used ? '' : ' unused'}${pinned.has(n.id) ? ' pinned' : ''}`,
    );
    g.dataset['id'] = n.id;
    const label = text(x, y, n.name);
    label.setAttribute('class', 'arg-name');
    g.append(hitArea(x, width), label);
    return g;
  });
  return [...roles, ...args];
}

/**
 * An arrow above a node to expand its producers and one below for its
 * consumers, hollow while that way is expanded (as the navigation view's badges). They sit near the right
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
    // Larger than the arrow, and over the node's border: the pointer coming near shows the
    // arrow (hidden, it still takes the pointer) and it is easy to hit.
    const hit = rect(
      x - ARROW_HALF - ARROW_REACH,
      Math.min(base, tip) - ARROW_REACH,
      2 * (ARROW_HALF + ARROW_REACH),
      ARROW_HEIGHT + 2 * ARROW_REACH,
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

/** A node's line from `left` on: region chevron, pin, then label. */
function lineOf(node: GraphNode, height: number, left = PAD_X): SVGElement[] {
  const line: SVGElement[] = [];
  if (node.region) line.push(chevron(node.region, height));
  const afterChevron = left + chevronRoom(node);
  if (node.pinned) line.push(pin(afterChevron, height));
  const label = text(afterChevron + pinRoom(node), height / 2, node.label);
  label.setAttribute('class', 'label');
  return [...line, label];
}

/** A pushpin: it marks a pinned node, and takes no click of its own. */
function pin(x: number, height: number): SVGPathElement {
  const y = height / 2 - PIN / 2;
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    `M ${x + 2.5} ${y} h 5 M ${x + 3.5} ${y} v 3.5 L ${x + 1.5} ${y + 6} h 7 L ${x + 6.5} ${y + 3.5} v -3.5 M ${x + 5} ${y + 6} v 4`,
  );
  path.setAttribute('class', 'pin');
  return path;
}

/**
 * The fold chevron an editor shows: pointing right on a closed region op
 * (a click opens it), down on an open one's box (a click closes it).
 */
function chevron(region: 'closed' | 'open', height: number): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'region-toggle');
  const top = height / 2 - CHEVRON / 2;
  const hit = rect(PAD_X - 3, top - 3, CHEVRON + 6, CHEVRON + 6);
  hit.setAttribute('class', 'toggle-hit');
  const path = document.createElementNS(SVG_NS, 'path');
  const [x, y, s] = [PAD_X, top, CHEVRON];
  path.setAttribute(
    'd',
    region === 'closed'
      ? `M ${x + s * 0.35} ${y + s * 0.15} L ${x + s * 0.7} ${y + s * 0.5} L ${x + s * 0.35} ${y + s * 0.85}`
      : `M ${x + s * 0.15} ${y + s * 0.35} L ${x + s * 0.5} ${y + s * 0.7} L ${x + s * 0.85} ${y + s * 0.35}`,
  );
  path.setAttribute('class', 'chevron');
  g.append(hit, path);
  return g;
}

function drawNode(node: GraphNode, box: Box, loopVariable: boolean): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'node');
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  g.dataset['id'] = node.id;
  // The tint is translucent: an opaque base keeps edges behind the node out of sight.
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', 'node-base');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'tint node-tint');
  const line = lineOf(node, box.height, PAD_X + (loopVariable ? ROUND_PAD : 0));
  if (loopVariable) {
    for (const shape of [base, tint]) shape.setAttribute('rx', String(box.height / 2));
  }
  g.append(base, tint, ...line, ...wayArrows(node, box));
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
