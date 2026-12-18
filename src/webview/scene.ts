import type { ContextBox, EdgeKind, GraphModel, GraphNode } from '../core/graph/graphModel';
import { arrowEnds } from './arrowEnds';
import { trunkKind } from './branches';
import type { Detour } from './detours';
import { aboutMemref } from './aboutMemref';
import { lineText, toggleOf } from './groupLine';
import { groupOutlineOf, markOutlineOf, type Rounded } from './outlines';
import { lineName, type LineRef } from './pickedLine';
import type {
  BoundName,
  Box,
  Layout,
  PlacedCells,
  PlacedEdge,
  Point,
  RegionFrame,
  Section,
  StripName,
} from './layout';
import {
  CHEVRON,
  chevronRoom,
  headerSize,
  labelMiddle,
  type Metrics,
  NAME_GAP,
  nameStarts,
  type NodeLine,
  nodeSize,
  PAD_X,
  PIN,
  pinRoom,
  ROUND_PAD,
  stripOf,
  TAG_SCALE,
  tagLineMiddle,
  tagLineOf,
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

/** The arrowhead at the start of a memref's line out of an op that modifies it, pointing out. */
export const CHANGE_OUT_ARROW = 'url(#arrow-modified-out)';

/**
 * The arrowheads edges share, for the SVG's defs: one for a line's end in
 * each colour, and one for the start of a memref's line out of an op that
 * modifies it.
 */
export function arrowMarkers(): SVGMarkerElement[] {
  return [
    arrowMarker('arrow', 'arrow-head'),
    arrowMarker('arrow-linked', 'arrow-head linked'),
    arrowMarker('arrow-modified', 'arrow-head modified'),
    arrowMarker('arrow-picked', 'arrow-head picked'),
    arrowMarker('arrow-modified-out', 'arrow-head modified', 'out'),
    arrowMarker('arrow-picked-out', 'arrow-head picked', 'out'),
  ];
}

/**
 * An arrowhead by id. One `in` has its tip at a line's end; one `out` has its
 * base at a line's start and points along the line, away from where it starts.
 */
function arrowMarker(id: string, headClass: string, way: 'in' | 'out' = 'in'): SVGMarkerElement {
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.id = id;
  for (const [name, value] of Object.entries({
    viewBox: '0 0 10 10',
    refX: way === 'in' ? '10' : '0',
    refY: '5',
    markerWidth: '8',
    markerHeight: '8',
    orient: way === 'in' ? 'auto-start-reverse' : 'auto',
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
  // An open op with `ins` and `outs` shows its strip's ticks even when it names nothing.
  const stripped = new Set([
    ...layout.strips.keys(),
    ...layout.bounds.map((b) => b.box),
    ...[...layout.cells.keys()].filter(
      (id) => layout.regions.has(id) || model.boxes.some((b) => b.id === id),
    ),
  ]);
  // Outer boxes first, so inner ones are drawn over them.
  const around = new Map([...model.nodes, ...model.boxes].map((n) => [n.id, n.box]));
  const outerFirst = [...model.nodes.filter((n) => layout.regions.has(n.id)), ...model.boxes].sort(
    (a, b) => depth(around, a) - depth(around, b),
  );
  const heads = document.createElementNS(SVG_NS, 'g');
  for (const node of outerFirst) {
    const box = layout.boxes.get(node.id);
    if (!box) continue;
    if (node.group) {
      const parts = drawGroupBox(node, box, metrics, ownerOf(around, model.boxes, node.id));
      regions.append(parts.body);
      heads.append(parts.head);
      continue;
    }
    const { body, head } = drawRegion(node, box, metrics, stripped.has(node.id));
    // On the box's top edge, over the header as the lines into the strip are.
    const cells = layout.cells.get(node.id);
    if (cells) head.append(...ticks(cells, box));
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
  const arrows = arrowEnds(layout);
  const grouped = new Set(model.nodes.filter((n) => n.grouped).map((n) => n.id));
  // A memref's line into an op that modifies it ends in the change's arrowhead.
  const modified = new Set(layout.detours.map((d) => changeKey(d.node, d.name)));
  const changes = (edge: PlacedEdge) => modified.has(changeKey(edge.target, edge.value));
  const edges = document.createElementNS(SVG_NS, 'g');
  const hits = document.createElementNS(SVG_NS, 'g');
  layout.edges.forEach((edge, index) => {
    if (edge.points.length < 2) return;
    // A value leaving a region ends inside its box, a loop's bound at the variable in it.
    const atOutline = grouped.has(edge.target) && edge.kind !== 'exit' && !edge.bound && !edge.open;
    const points = atOutline ? toOutline(edge.points) : edge.points;
    // What it shares with others is drawn once, as a trunk.
    const own = points.slice(edge.branch);
    const line = (part: Point[], kind: EdgeKind, arrow: boolean): void => {
      if (part.length < 2) return;
      edges.append(edgePath(edge, index, part, kind, arrow && { changes: changes(edge) }));
      hits.append(hitPath(part, { edge: index }));
    };
    const arrow = arrows[index]!;
    if (edge.leaves === undefined) line(own, edge.kind, arrow);
    else {
      // Past a region's ops: an ordinary line until it has the changes made there.
      const leaves = Math.max(0, edge.leaves - edge.branch);
      line(own.slice(0, leaves + 1), 'use', false);
      line(own.slice(leaves), edge.kind, arrow);
    }
  });
  // The rest of a value's line into an op's other groups: drawn, coloured and named as the line.
  for (const fork of layout.forks) {
    const edge = layout.edges[fork.edge]!;
    const points = grouped.has(edge.target) ? toOutline(fork.points) : fork.points;
    edges.append(edgePath(edge, fork.edge, points, edge.kind, { changes: changes(edge) }));
    hits.append(hitPath(points, { edge: fork.edge }));
  }
  layout.trunks.forEach(({ points, edges: of }, trunk) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathOf(points));
    path.dataset['line'] = lineName({ trunk });
    hits.append(hitPath(points, { trunk }));
    path.setAttribute(
      'class',
      `edge edge-${trunkKind(of.map((i) => kindBefore(layout.edges[i]!)))}`,
    );
    path.dataset['edges'] = of.join(' ');
    edges.append(path);
  });
  for (const detour of layout.detours) edges.append(...drawDetour(detour));
  for (const { at, modified, edges: of } of layout.dots)
    edges.append(junctionDot(at, of, modified));
  for (const { box, text: content, edges: of } of layout.labels)
    edges.append(edgeName(box.x + NAME_GAP, box.y + box.height / 2, content, of));
  for (const join of layout.joins) if (join.at) edges.append(junctionDot(join.at, join.edges));
  const loopVariables = new Set(layout.joins.map((join) => join.variable));
  const nodes = document.createElementNS(SVG_NS, 'g');
  for (const node of model.nodes) {
    const box = layout.boxes.get(node.id);
    if (box && !layout.regions.has(node.id))
      nodes.append(
        drawNode(node, box, loopVariables.has(node.id), metrics, layout.cells.get(node.id)),
      );
  }
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  for (const id of stripped) {
    const box = layout.boxes.get(id);
    const owner = layout.sections.get(id) ?? outerFirst.find((n) => n.id === id);
    if (!box || !owner) continue;
    const names = layout.strips.get(id) ?? [];
    const bounds = layout.bounds.filter((b) => b.box === id);
    nodes.append(...stripNames(names, bounds, box, stripOf(owner, metrics), metrics, byId));
  }
  // Under the lines, which keep their own pointer (a memref's says what changed it).
  layer.replaceChildren(regions, hits, edges, heads, nodes);
}

/**
 * A wide, unseen copy of a line: lines are thin, so a double-click a few
 * pixels off one still finds it.
 */
function hitPath(points: Point[], line: LineRef): SVGPathElement {
  const hit = document.createElementNS(SVG_NS, 'path');
  hit.setAttribute('d', pathOf(points));
  hit.setAttribute('class', 'edge-hit');
  hit.dataset['line'] = lineName(line);
  return hit;
}

/**
 * The nearest box around an open group's that is no group: open groups are
 * unfilled, so what shows through them is that box's colour.
 */
function ownerOf(
  around: ReadonlyMap<string, string | undefined>,
  boxes: readonly ContextBox[],
  id: string,
): string | undefined {
  const groups = new Set(boxes.flatMap((b) => (b.group ? [b.id] : [])));
  let box = around.get(id);
  while (box !== undefined && groups.has(box)) box = around.get(box);
  return box;
}

/** How many boxes enclose a node, given the box around each. */
function depth(around: ReadonlyMap<string, string | undefined>, node: { id: string }): number {
  let n = 0;
  for (let box = around.get(node.id); box !== undefined; n++) box = around.get(box);
  return n;
}

/**
 * A region op shown with its body, in two parts sharing its id (both are
 * coloured and moved with it): the outlined box and its strip under the
 * edges, and its header over them, so lines into the box pass under the
 * header instead of through its text. Only the header takes the pointer,
 * so a drag inside the box pans. One that is no node has no chevron and no
 * arrows, and a click on it is on empty space.
 */
function drawRegion(
  node: GraphNode | ContextBox,
  box: Box,
  metrics: Metrics,
  args: boolean,
): { body: SVGGElement; head: SVGGElement } {
  const isNode = 'kind' in node;
  const part = (): SVGGElement => {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', isNode ? 'node region' : 'node region context');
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
  if (isNode) body.append(...outlines(node, { ...box, x: 0, y: 0, rx: CORNER }));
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
  head.append(cover, coverTint, hit, ...lineOf(node, header, metrics));
  if (isNode) head.append(...wayArrows(node, arrowsAt(box), box.height));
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

/**
 * An open group: its ops in a gray dashed box, its name in gray italics at the
 * top after the chevron that closes it, as a section of a region op is drawn,
 * so it is not taken for an op of the IR. Under the name, the colour of the
 * box around it (`owner`), so lines into the group pass under the name
 * without a bar showing. Both parts move and fade with that box, as a section
 * does with its own; only the header takes the pointer, for its tooltip and
 * chevron.
 */
function drawGroupBox(
  box: ContextBox,
  at: Box,
  metrics: Metrics,
  owner: string | undefined,
): { body: SVGGElement; head: SVGGElement } {
  const part = (): SVGGElement => {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'section group-box');
    g.setAttribute('transform', `translate(${at.x} ${at.y})`);
    g.dataset['section'] = box.id;
    if (owner !== undefined) g.dataset['owner'] = owner;
    return g;
  };
  const header = headerSize(box, metrics).height;
  const body = part();
  const outline = rect(0, 0, at.width, at.height);
  outline.setAttribute('class', 'section-outline frame');
  body.append(outline);
  const head = part();
  head.classList.add('context');
  head.dataset['id'] = box.id;
  const cover = rect(1, 1, at.width - 2, header - 1);
  cover.setAttribute('class', 'node-base frame');
  const coverTint = rect(1, 1, at.width - 2, header - 1);
  coverTint.setAttribute('class', 'tint region-tint head-tint frame');
  const hit = rect(0, 0, at.width, header);
  hit.setAttribute('class', 'header');
  head.append(cover, ...(owner === undefined ? [] : [coverTint]), hit);
  head.append(...lineOf(box, header, metrics));
  return { body, head };
}

/** A junction's dot is this wide; it sits over its edges. */
const JUNCTION_RADIUS = 3.5;

/** How an edge is drawn before it leaves the lines it shares: a memref's line past a region's ops is ordinary until it has the changes made there. */
function kindBefore({ kind, leaves, branch }: PlacedEdge): EdgeKind {
  return leaves !== undefined && leaves >= branch ? 'use' : kind;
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

/** A memref's line out of an op that modifies it, from an arrowhead pointing out, and the memref's name. */
function drawDetour({ out, name, label, edges }: Detour): SVGElement[] {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathOf(out));
  path.setAttribute('class', 'detour');
  path.setAttribute('marker-start', CHANGE_OUT_ARROW);
  path.dataset['edges'] = edges.join(' ');
  return [path, edgeName(label.x + NAME_GAP, label.y, name, edges)];
}

/** An op and a memref it modifies, as one key. */
function changeKey(node: string, memref: string): string {
  return `${node} ${memref}`;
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
 * its argument's node: it can be clicked, hovered, coloured and expanded. A loop's start,
 * step and end are named beside their lines too, each standing for the node of
 * the value it is set to.
 */
function stripNames(
  names: readonly StripName[],
  bounds: readonly BoundName[],
  box: Box,
  frame: Pick<RegionFrame, 'header' | 'strip'>,
  metrics: Metrics,
  nodes: ReadonlyMap<string, GraphNode>,
): SVGElement[] {
  const y = box.y + frame.header + frame.strip / 2;
  const starts = nameStarts(names, bounds, box.x, metrics);
  // A marked name's outline goes around this area, under the name.
  const hitArea = (x: number, width: number): SVGRectElement[] => {
    const area = {
      x: x - 2,
      y: y - frame.strip / 2 + 1,
      width: width + 4,
      height: frame.strip - 2,
    };
    const hit = rect(area.x, area.y, area.width, area.height);
    hit.setAttribute('class', 'arg-hit');
    return [markOutline(markOutlineOf({ ...area, rx: CORNER }, undefined)), hit];
  };
  const roles = bounds.map((b) => {
    const x = b.x + NAME_GAP;
    const g = document.createElementNS(SVG_NS, 'g');
    // Not a `node`: the value's node is drawn elsewhere, and moves on its own.
    g.setAttribute('class', 'bound');
    g.dataset['node'] = b.node;
    g.dataset['edge'] = String(b.edge);
    g.append(...hitArea(x, metrics.measure(b.role)), edgeName(x, y, b.role, [b.edge]));
    return g;
  });
  const args = names.map((n, i) => {
    const width = metrics.measure(n.name);
    const x = starts[i]!;
    const node = nodes.get(n.id)!;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `node arg${n.used ? '' : ' unused'}${node.pinned ? ' pinned' : ''}`);
    g.dataset['id'] = n.id;
    const label = text(x, y, n.name);
    label.setAttribute('class', 'arg-name');
    const arrows = document.createElementNS(SVG_NS, 'g');
    arrows.setAttribute('transform', `translate(0 ${box.y + frame.header})`);
    // No larger than they are: they lie over the box's header and what is under the strip.
    arrows.append(...wayArrows(node, x + width / 2, frame.strip, 1));
    g.append(...hitArea(x, width), label, arrows);
    return g;
  });
  return [...roles, ...args];
}

/**
 * An arrow above a node to expand its producers and one below for its
 * consumers, at `x`, hollow while that way is expanded (as the navigation view's badges).
 */
function wayArrows(node: GraphNode, x: number, height: number, reach = ARROW_REACH): SVGGElement[] {
  return node.ways.map((way) => {
    const up = way === 'producers';
    // The tip points away from the node; the base sits on its border.
    const base = up ? -1 : height + 1;
    const tip = up ? base - ARROW_HEIGHT : base + ARROW_HEIGHT;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `way${node.expanded.includes(way) ? ' expanded' : ''}`);
    g.dataset['way'] = way;
    // Larger than the arrow, and over the node's border: the pointer coming near shows the
    // arrow (hidden, it still takes the pointer) and it is easy to hit.
    const hit = rect(
      x - ARROW_HALF - reach,
      Math.min(base, tip) - reach,
      2 * (ARROW_HALF + reach),
      ARROW_HEIGHT + 2 * reach,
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

/** Near a box's right end, clear of where edges usually meet it. */
function arrowsAt(box: Box): number {
  return box.width - ARROW_INSET;
}

/**
 * A node's line from `left` on: region chevron, pin, then label; and under the
 * label, a tagged node's tags, in a smaller font.
 */
function lineOf(node: NodeLine, height: number, metrics: Metrics, left = PAD_X): SVGElement[] {
  const line: SVGElement[] = [];
  const middle = labelMiddle(node, height, metrics);
  const toggle = toggleOf(node);
  if (toggle) line.push(chevron(toggle, middle, node.group?.key));
  const afterChevron = left + chevronRoom(node);
  if (node.pinned) line.push(pin(afterChevron, middle));
  const label = text(afterChevron + pinRoom(node), middle, lineText(node));
  label.setAttribute('class', 'label');
  line.push(label);
  const tags = tagLineOf(node, metrics);
  if (tags) {
    const under = text(afterChevron + pinRoom(node), tagLineMiddle(height, metrics), tags.text);
    under.setAttribute('class', 'tags');
    // The size it was measured at; an export reads it back as it reads the colours.
    under.style.fontSize = `calc(var(--vscode-editor-font-size) * ${TAG_SCALE})`;
    line.push(under);
  }
  return line;
}

/** A pushpin: it marks a pinned node, and takes no click of its own. */
function pin(x: number, middle: number): SVGPathElement {
  const y = middle - PIN / 2;
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    `M ${x + 2.5} ${y} h 5 M ${x + 3.5} ${y} v 3.5 L ${x + 1.5} ${y + 6} h 7 L ${x + 6.5} ${y + 3.5} v -3.5 M ${x + 5} ${y + 6} v 4`,
  );
  path.setAttribute('class', 'pin');
  return path;
}

/**
 * The fold chevron an editor shows: pointing right on a closed region op or
 * group (a click opens it), down on an open one's box (a click closes it). A
 * group's names the group, whose box is no node.
 */
function chevron(region: 'closed' | 'open', middle: number, group?: string): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'region-toggle');
  if (group !== undefined) g.dataset['group'] = group;
  const top = middle - CHEVRON / 2;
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

/**
 * A node; one with `ins` and `outs` has a tick on its top edge where each group after the
 * first starts. A closed group is unfilled, its outline dashed, as an open group's box is:
 * it is no op of the IR.
 */
function drawNode(
  node: GraphNode,
  box: Box,
  loopVariable: boolean,
  metrics: Metrics,
  cells: PlacedCells | undefined,
): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  const group = node.kind === 'group';
  g.setAttribute('class', group ? 'node group' : 'node');
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  g.dataset['id'] = node.id;
  // The tint is translucent: an opaque base keeps edges behind the node out of sight. A
  // group has none, but takes the pointer all over as a node does.
  const base = rect(0, 0, box.width, box.height);
  base.setAttribute('class', group ? 'group-hit' : 'node-base');
  const tint = rect(0, 0, box.width, box.height);
  tint.setAttribute('class', 'tint node-tint');
  const line = lineOf(node, box.height, metrics, PAD_X + (loopVariable ? ROUND_PAD : 0));
  const corner = loopVariable ? box.height / 2 : CORNER;
  for (const shape of [base, tint]) shape.setAttribute('rx', String(corner));
  g.append(...outlines(node, { ...box, x: 0, y: 0, rx: corner }));
  g.append(base, tint, ...(cells ? ticks(cells, box) : []));
  g.append(...line, ...wayArrows(node, arrowsAt(box), box.height));
  return g;
}

/** How far a tick reaches each side of the edge it crosses. */
const TICK = 4;

/** A short tick across the edge at each group's start but the first, in coordinates from `origin`. */
function ticks(cells: PlacedCells, origin: Point): SVGElement[] {
  const y = cells.y - origin.y;
  return cells.cells.slice(1).map(({ x }) => {
    const tick = document.createElementNS(SVG_NS, 'path');
    tick.setAttribute('d', `M ${x - origin.x} ${y - TICK} V ${y + TICK}`);
    tick.setAttribute('class', 'cell-tick');
    return tick;
  });
}

/**
 * One drawn part of an edge's line, coloured and named with it. Its arrowhead
 * is the change's when `changes`: the op it leads to modifies its memref.
 */
function edgePath(
  edge: PlacedEdge,
  index: number,
  part: Point[],
  kind: EdgeKind,
  arrow: false | { changes: boolean },
): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  path.dataset['index'] = String(index);
  path.dataset['source'] = edge.source;
  path.dataset['target'] = edge.target;
  path.setAttribute('d', pathOf(part));
  path.setAttribute('class', `edge edge-${kind}`);
  path.dataset['line'] = lineName({ edge: index });
  const about = aboutMemref(edge);
  if (about !== undefined) {
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = about;
    path.append(title);
  }
  if (!arrow) path.dataset['through'] = '';
  else {
    if (arrow.changes) path.dataset['changes'] = '';
    path.setAttribute('marker-end', arrowOf(kind, false, arrow.changes));
  }
  return path;
}

/**
 * An edge's arrowhead. A change to a memref, and a memref's line into an op
 * that modifies it, keep the change's colour when the op is selected.
 */
export function arrowOf(kind: string, linked: boolean, changes = false): string {
  if (kind === 'memory' || changes) return 'url(#arrow-modified)';
  return linked ? 'url(#arrow-linked)' : 'url(#arrow)';
}

/** Where a line into a node with a group outline ends: on the outline, short of the box. */
const OUTLINE_END = 3;

/**
 * The outlines around a node's box: its group's, if it is one of the ops the
 * focus was followed to from another pass, and its mark's, shown only while
 * it is marked. The mark's goes outside the group's, so both show.
 */
function outlines(node: GraphNode, box: Rounded): SVGRectElement[] {
  if (!node.grouped) return [markOutline(markOutlineOf(box, undefined))];
  const group = groupOutlineOf({ ...box, rx: CORNER });
  const outline = shaped(group);
  outline.setAttribute('class', 'group-outline');
  return [markOutline(markOutlineOf(box, group)), outline];
}

/** A mark's outline, hidden until its node is marked. */
function markOutline(shape: Rounded): SVGRectElement {
  const outline = shaped(shape);
  outline.setAttribute('class', 'mark-outline');
  return outline;
}

function shaped(shape: Rounded): SVGRectElement {
  const r = rect(shape.x, shape.y, shape.width, shape.height);
  r.setAttribute('rx', String(shape.rx));
  return r;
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
