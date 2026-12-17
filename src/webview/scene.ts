import type { EdgeKind, GraphEdge, GraphModel, GraphNode } from '../core/graph/graphModel';
import type { Detour } from './detours';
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
import {
  CHEVRON,
  chevronRoom,
  headerSize,
  type Metrics,
  NAME_GAP,
  nameStarts,
  nodeSize,
  PAD_X,
  PIN,
  pinRoom,
  ROUND_PAD,
  stripOf,
} from './sizes';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** The radius of a box's corners. */
const CORNER = 3;
/** A way arrow's half width and height, and its distance in from the node's right end. */
const ARROW_HALF = 5;
const ARROW_HEIGHT = 7;
const ARROW_INSET = 12;
/** How near the pointer comes to an arrow before it shows. */
const ARROW_REACH = 8;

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
  const grouped = new Set(model.nodes.filter((n) => n.grouped).map((n) => n.id));
  const edges = document.createElementNS(SVG_NS, 'g');
  layout.edges.forEach((edge, index) => {
    if (edge.points.length < 2) return;
    // A value leaving a region ends inside its box, a loop's bound at the variable in it.
    const atOutline = grouped.has(edge.target) && edge.kind !== 'exit' && !edge.bound && !edge.open;
    const points = atOutline ? toOutline(edge.points) : edge.points;
    const line = (part: Point[], kind: EdgeKind, arrow: boolean): void => {
      const path = document.createElementNS(SVG_NS, 'path');
      path.dataset['index'] = String(index);
      path.dataset['source'] = edge.source;
      path.dataset['target'] = edge.target;
      path.setAttribute('d', pathOf(part));
      path.setAttribute('class', `edge edge-${kind}`);
      const about = aboutMemref(edge);
      if (about !== undefined) {
        const title = document.createElementNS(SVG_NS, 'title');
        title.textContent = about;
        path.append(title);
      }
      if (!arrow) path.dataset['through'] = '';
      else path.setAttribute('marker-end', arrowOf(kind, false));
      edges.append(path);
    };
    const arrow = !edge.open && !through.has(edge.target);
    if (edge.leaves === undefined) line(points, edge.kind, arrow);
    else {
      // Past a region's ops: an ordinary line until it has the changes made there.
      line(points.slice(0, edge.leaves + 1), 'use', false);
      line(points.slice(edge.leaves), edge.kind, arrow);
    }
  });
  for (const detour of layout.detours) edges.append(...drawDetour(detour));
  for (const { at, modified, edges: of } of layout.dots)
    edges.append(junctionDot(at, of, modified));
  for (const { box, text: content, edges: of } of layout.labels)
    edges.append(edgeName(box.x + NAME_GAP, box.y + box.height / 2, content, of));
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
  if (node.grouped) body.append(groupOutline(box));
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
function junctionDot(at: Point, edges: readonly number[], modified = false): SVGCircleElement {
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', String(at.x));
  dot.setAttribute('cy', String(at.y));
  dot.setAttribute('r', String(JUNCTION_RADIUS));
  dot.setAttribute('class', `junction${modified ? ' modified' : ''}`);
  dot.dataset['edges'] = edges.join(' ');
  return dot;
}

/** The lines round an op that modifies a memref, their two dots, and the memref's name where its line goes on. */
function drawDetour({ round, out, name, label, edges }: Detour): SVGElement[] {
  const lines = [round, out].map((points) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathOf(points));
    path.setAttribute('class', 'detour');
    path.dataset['edges'] = edges.join(' ');
    return path;
  });
  return [
    ...lines,
    junctionDot(round[0]!, edges, true),
    junctionDot(out[1]!, edges, true),
    edgeName(label.x + NAME_GAP, label.y, name, edges),
  ];
}

/** A name beside a line; coloured with its edges, and not a node of its own. */
function edgeName(x: number, y: number, content: string, edges: readonly number[]): SVGTextElement {
  const name = text(x, y, content);
  name.setAttribute('class', 'junction-name');
  name.dataset['edges'] = edges.join(' ');
  return name;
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
  const starts = nameStarts(names, bounds, box.x, metrics);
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
  const args = names.map((n, i) => {
    const width = metrics.measure(n.name);
    const x = starts[i]!;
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
  if (node.grouped) g.append(groupOutline(box));
  g.append(base, tint, ...line, ...wayArrows(node, box));
  return g;
}

/** An edge's arrowhead: a change to a memref keeps its own colour when its op is selected. */
export function arrowOf(kind: string, linked: boolean): string {
  if (kind === 'memory') return 'url(#arrow-modified)';
  return linked ? 'url(#arrow-linked)' : 'url(#arrow)';
}

/** What the pointer on a memref's line says, where the line alone doesn't. */
function aboutMemref({ kind, value, as }: GraphEdge): string | undefined {
  if (kind === 'memory')
    return as === undefined ? `${value}, modified` : `${value}, modified as ${as}`;
  if (kind === 'leave') return `${value}, modified in the region`;
  if (kind === 'next') return `${value}, as this iteration leaves it for the next`;
  return undefined;
}

/** How far outside a node the middle of its group's outline is, and where the outline ends. */
const OUTLINE_GAP = 1.5;
const OUTLINE_END = 3;

/** An outline around a node, against its border: one of the ops the focus was followed to from another pass. */
function groupOutline(box: Box): SVGRectElement {
  const outline = rect(
    -OUTLINE_GAP,
    -OUTLINE_GAP,
    box.width + 2 * OUTLINE_GAP,
    box.height + 2 * OUTLINE_GAP,
  );
  // Round the same corner as the border inside it.
  outline.setAttribute('rx', String(CORNER + OUTLINE_GAP));
  outline.setAttribute('class', 'group-outline');
  return outline;
}

/** A line's points with its end moved back to the outline of the node it leads to, which would cover its arrowhead. */
function toOutline(points: readonly Point[]): Point[] {
  const [before, end] = points.slice(-2);
  if (!before || !end) return [...points];
  const length = Math.hypot(end.x - before.x, end.y - before.y);
  if (length <= OUTLINE_END) return [...points];
  const back = OUTLINE_END / length;
  return [
    ...points.slice(0, -1),
    { x: end.x + (before.x - end.x) * back, y: end.y + (before.y - end.y) * back },
  ];
}

function rect(x: number, y: number, width: number, height: number): SVGRectElement {
  const r = document.createElementNS(SVG_NS, 'rect');
  r.setAttribute('x', String(x));
  r.setAttribute('y', String(y));
  r.setAttribute('width', String(width));
  r.setAttribute('height', String(height));
  r.setAttribute('rx', String(CORNER));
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
