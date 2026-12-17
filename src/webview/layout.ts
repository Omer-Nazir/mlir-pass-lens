import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { BoundRole, GraphEdge, GraphModel, GraphNode } from '../core/graph/graphModel';

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export interface PlacedEdge extends GraphEdge {
  /** From the source's border to the target's, bends in between. */
  points: Point[];
}

export interface Layout {
  width: number;
  height: number;
  /** Every node's box, in the drawing's coordinates; a region box holds its children's. */
  boxes: Map<string, Box>;
  /** Region ops drawn as boxes around the nodes of their body. */
  regions: Set<string>;
  edges: PlacedEdge[];
  /** Each open region's arguments, named in a strip under its header, by box or section. */
  strips: Map<string, StripName[]>;
  /** The sections of open region boxes, by id; their boxes are in `boxes`. */
  sections: Map<string, Section>;
  /** Where a value a terminator passes two ways splits. */
  junctions: Junction[];
  /** The start, step and end of loops drawn with their variable, named in their strips too. */
  bounds: BoundName[];
  /** Where those lines join into the loop's variable. */
  joins: Join[];
}

/** A loop's start, step or end, named in its strip beside its line. */
export interface BoundName {
  /** The loop's box. */
  box: string;
  role: BoundRole;
  /** The node of the value it is set to, which the name stands for. */
  node: string;
  /** That value's name. */
  value: string;
  /** Where its line crosses the box's top. */
  x: number;
  /** Its edge, as an index into `edges`. */
  edge: number;
}

/**
 * A loop's variable, drawn as a node in its box, that the lines of the
 * loop's start, step and end join into.
 */
export interface Join {
  variable: string;
  /** The dot where the lines meet; none for a single line. */
  at: Point | undefined;
  /** The edges that join, as indices into `edges`. */
  edges: number[];
}

/**
 * A value a terminator passes two ways or more, as `scf.yield %next` does
 * (out to the loop's result, and back round the loop): drawn once out of
 * the terminator, named, down to a dot where it splits. Its edges' points
 * all start with that one line.
 */
export interface Junction {
  /** The terminator. */
  source: string;
  /** The value it passes, named beside the line. */
  operand: string;
  /** Where the line leaves the terminator. */
  start: Point;
  /** The dot. */
  at: Point;
  /** Where the value's name goes, ELK keeping room for it; none without a size for it. */
  name: Box | undefined;
  /** The edges it splits into, as indices into `edges`. */
  edges: number[];
}

/**
 * One region of an open region op with several (an `scf.while`'s `before`
 * and `do`, an `scf.if`'s `then` and `else`), drawn as a box inside its box
 * around the nodes of that region, its arguments named in its own strip.
 */
export interface Section {
  /** The region op's box. */
  owner: string;
  /** Which of its regions. */
  index: number;
  /** Shown at its top left; empty for none. */
  name: string;
}

/**
 * An argument named in its region's strip: beside the line that carries
 * its value (`x`, where the line crosses the box's top), or, with no line,
 * after the others. One with no line is named only when it is the focus or pinned.
 */
export interface StripName {
  id: string;
  name: string;
  x: number | undefined;
  /** Something inside the region uses it. */
  used: boolean;
}

/** A region box's (or section's) header and the room around its body. */
export interface RegionFrame {
  header: number;
  /** Room on the header's left that lines into the box keep clear of: a section's name. */
  label?: number;
  /** The header's width: the box is never narrower. */
  minWidth: number;
  /** The strip naming the region's arguments, under the header; 0 without arguments. */
  strip: number;
  /** Least room between two lines crossing the box's top: an argument's name fits beside its line. */
  portGap: number;
  /** Room on the right for the names without a line, after the last line's name. */
  loose?: number;
}

/** Least room between two nodes side by side. */
const NODE_GAP = 24;

/**
 * Data flows down. Thoroughness 1 more than halves layout time on real
 * dumps (wide graphs with long edges) for a layout about as compact.
 */
const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.layered.thoroughness': '1',
  'elk.spacing.nodeNode': String(NODE_GAP),
  'elk.layered.spacing.nodeNodeBetweenLayers': '36',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
};
/** One layout across region boxes, with every coordinate relative to the drawing. */
const ROOT_OPTIONS = {
  ...OPTIONS,
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.json.edgeCoords': 'ROOT',
  'elk.json.shapeCoords': 'ROOT',
};
const REGION_PAD = 12;

/**
 * A region box's ports. Values come in at the top, one port per value, so
 * a value used several times inside crosses the border once and then
 * splits, and two values never share a line. Values leave at the bottom,
 * one port per edge; the box's own results one port each, where the
 * terminator handing it out ends and its users' lines start. Each argument
 * has a port of its own at the top: the value bound to it ends there, and
 * its uses inside start there.
 */
const inPort = (id: string, value: string) => `${id}:in:${value}`;
const outPort = (id: string, edge: number) => `${id}:out:${edge}`;
const resultPort = (id: string, value: string) => `${id}:result:${value}`;
const argPort = (id: string, argument: string) => `${id}:arg:${argument}`;
/** A loop's start, step and end each come in through a port of their own, and join at one on its variable. */
const boundPort = (id: string, role: BoundRole) => `${id}:bound:${role}`;
const joinPort = (id: string) => `${id}:join`;
const sectionId = (box: string, index: number) => `${box}#${index}`;
/** A value a terminator passes two ways leaves through a port of its own on the terminator's bottom. */
const passPort = (id: string, operand: string) => `${id}:pass:${operand}`;

/**
 * Places the model's nodes with ELK; `size` gives each node's box. A node
 * that other shown nodes name as their parent is a region box around them:
 * its body's values leave through a port at its bottom, from which its
 * users are reached. `size` is told of a loop's variable that its bounds
 * join into; `frame` gets the names in the box's strip, then those of them
 * without a line.
 */
export async function layoutGraph(
  model: GraphModel,
  size: (node: GraphNode, loopVariable: boolean) => { width: number; height: number },
  elk: Pick<ELK, 'layout'>,
  frame: (
    node: GraphNode | Section,
    names: readonly string[],
    loose: readonly string[],
  ) => RegionFrame = (node) => ({
    header: 0,
    minWidth: 'owner' in node ? 0 : size(node, false).width,
    strip: 0,
    portGap: 0,
  }),
  /** A junction's value name: ELK keeps room for it beside its line. */
  nameSize: (name: string) => { width: number; height: number } = () => ({ width: 0, height: 0 }),
): Promise<Layout> {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  /** The box (or section) holding each node, and the box holding each section. */
  const parents = new Map<string, string | undefined>();
  const sections = new Map<string, Section>();
  for (const node of model.nodes) {
    // A parent that isn't shown leaves the node at the top level.
    let parent = node.parent !== undefined && byId.has(node.parent) ? node.parent : undefined;
    const names = parent === undefined ? undefined : byId.get(parent)!.sections;
    if (parent !== undefined && names && node.section !== undefined) {
      const id = sectionId(parent, node.section);
      if (!sections.has(id)) {
        sections.set(id, { owner: parent, index: node.section, name: names[node.section] ?? '' });
        parents.set(id, parent);
      }
      parent = id;
    }
    parents.set(node.id, parent);
  }
  /** What each box and section holds: nodes, and a box's sections in region order. */
  const children = new Map<string | undefined, string[]>();
  const ids = [
    ...[...sections.keys()].sort((a, b) => sections.get(a)!.index - sections.get(b)!.index),
    ...model.nodes.map((n) => n.id),
  ];
  for (const id of ids) {
    const parent = parents.get(id);
    const list = children.get(parent);
    if (list) list.push(id);
    else children.set(parent, [id]);
  }
  const containers = new Set([...children.keys()].filter((k): k is string => k !== undefined));
  const regions = new Set([...containers].filter((id) => byId.has(id)));
  const parentOf = (id: string): string | undefined => parents.get(id);
  /** The node and its enclosing region boxes, innermost first. */
  const chain = (id: string): string[] => {
    const ids: string[] = [];
    for (let at: string | undefined = id; at !== undefined; at = parentOf(at)) ids.push(at);
    return ids;
  };
  const within = (id: string, region: string) => chain(id).includes(region);
  /** The boxes around a node, innermost first. */
  const enclosing = (id: string) => chain(id).slice(1);

  // Edges to nodes not in the model would make ELK throw.
  const shown = model.edges.filter((e) => byId.has(e.source) && byId.has(e.target));
  /** The loops' variables that a start, step or end joins into: drawn as nodes in the loops' boxes. */
  const loopVariables = new Set(shown.flatMap((e) => (e.bound ? [e.bound.variable] : [])));
  /**
   * The box (or section) whose argument a node is: arguments of open regions
   * are named in its strip, not drawn, but for a loop's variable.
   */
  const argBox = (id: string): string | undefined => {
    const node = byId.get(id);
    const parent = parentOf(id);
    return node?.kind === 'argument' &&
      parent !== undefined &&
      containers.has(parent) &&
      !loopVariables.has(id)
      ? parent
      : undefined;
  };

  // An operand or capture into an open box is drawn as the edge to what uses it inside;
  // a loop's start, step and end are always drawn.
  const edges = shown.filter(
    (e) =>
      !(
        !e.bound &&
        (e.kind === 'capture' || e.kind === 'use') &&
        regions.has(e.target) &&
        shown.some(
          (o) => o.source === e.source && o.target !== e.target && within(o.target, e.target),
        )
      ),
  );
  const lined = new Set(edges.flatMap((e) => [e.source, e.target]));
  /** Whether a strip names an argument: nothing shown uses one without a line. */
  const isNamed = (node: GraphNode) => lined.has(node.id) || node.focus || node.pinned;
  // A terminator passing one value two ways (out to the result, and back round the loop
  // or on into a while loop's body) sends it out through one port: ELK runs its edges
  // together from there, and says where they split.
  const byOperand = new Map<string, number[]>();
  edges.forEach((e, i) => {
    if (e.operand === undefined) return;
    const key = `${e.source}>${e.operand}`;
    byOperand.set(key, [...(byOperand.get(key) ?? []), i]);
  });
  const forks = [...byOperand.values()]
    .filter((list) => list.length > 1)
    .map((list) => {
      const { source, operand } = edges[list[0]!]!;
      return { source, operand: operand!, port: passPort(source, operand!), edges: list };
    });
  const forkOf = new Map(forks.flatMap((f) => f.edges.map((i) => [i, f] as const)));
  /** The pass ports on each terminator's bottom, in operand order, with the value's name. */
  const passPorts = new Map<string, { id: string; name: string }[]>();
  for (const f of forks)
    passPorts.set(f.source, [...(passPorts.get(f.source) ?? []), { id: f.port, name: f.operand }]);
  /** Ports on a box's top for edges entering it, and on its bottom for edges leaving. */
  const entryPorts = new Map<string, Set<string>>();
  const exitPorts = new Map<string, Set<string>>();
  /** The box (or section) each port is on. */
  const portBox = new Map<string, string>();
  const port = (ports: Map<string, Set<string>>, box: string, id: string): string => {
    ports.set(box, (ports.get(box) ?? new Set()).add(id));
    portBox.set(id, box);
    return id;
  };
  /** ELK edges by the box holding both their ends (ELK wants them there). */
  const edgesIn = new Map<string | undefined, ElkExtendedEdge[]>();
  const add = (container: string | undefined, id: string, source: string, target: string) => {
    const edge: ElkExtendedEdge = { id, sources: [source], targets: [target] };
    const list = edgesIn.get(container);
    if (list) list.push(edge);
    else edgesIn.set(container, [edge]);
  };
  /** Each drawn edge's ELK edges, in order from source to target. */
  const pieces = edges.map((e, i) => {
    const fromBox = regions.has(e.source) && !within(e.target, e.source);
    const intoBox = regions.has(e.target) && !within(e.source, e.target);
    const leaving = e.kind === 'exit' && regions.has(e.target) && within(e.source, e.target);
    const sourceBox = argBox(e.source);
    const targetBox = argBox(e.target);
    const source =
      sourceBox !== undefined
        ? port(entryPorts, sourceBox, argPort(sourceBox, e.source))
        : fromBox
          ? port(exitPorts, e.source, resultPort(e.source, e.value))
          : (forkOf.get(i)?.port ?? e.source);
    const target =
      targetBox !== undefined
        ? port(entryPorts, targetBox, argPort(targetBox, e.target))
        : leaving
          ? port(exitPorts, e.target, resultPort(e.target, e.value))
          : e.bound
            ? joinPort(e.bound.variable)
            : intoBox
              ? port(entryPorts, e.target, inPort(e.target, e.source))
              : e.target;
    // The boxes around each end; a box's out-port is inside it for an edge leaving through it,
    // and an argument's port is on its box, outside it for the value coming in.
    const around = enclosing(e.source);
    const aroundTarget = leaving
      ? chain(e.target)
      : targetBox !== undefined
        ? enclosing(targetBox)
        : enclosing(e.bound?.variable ?? e.target);
    const common = around.find((box) => aroundTarget.includes(box));
    const up = common === undefined ? around : around.slice(0, around.indexOf(common));
    const down = (
      common === undefined ? aroundTarget : aroundTarget.slice(0, aroundTarget.indexOf(common))
    ).reverse();
    // ELK fails on some edges that cross a box's border: every crossing is through a port.
    const ids: string[] = [];
    let from = source;
    const piece = (container: string | undefined, to: string) => {
      const id = ids.length === 0 ? `e${i}` : `e${i}:${ids.length}`;
      add(container, id, from, to);
      ids.push(id);
      from = to;
    };
    for (const box of up) piece(box, port(exitPorts, box, outPort(box, i)));
    for (const box of down) {
      const through =
        e.bound && box === e.target ? boundPort(box, e.bound.role) : inPort(box, e.source);
      piece(parentOf(box), port(entryPorts, box, through));
    }
    piece(down[down.length - 1] ?? common, target);
    return ids;
  });

  // Regions can feed each other, as a while loop's `before` and `do` do: an edge from one
  // section on to a later one points down, so the sections stand in region order.
  const sectionOf = (end: string): Section | undefined => {
    const box = portBox.get(end);
    return box === undefined ? undefined : sections.get(box);
  };
  for (const list of edgesIn.values())
    for (const edge of list) {
      const from = sectionOf(edge.sources[0]!);
      const to = sectionOf(edge.targets[0]!);
      if (from && to && from.owner === to.owner && from.index < to.index)
        edge.layoutOptions = { 'elk.layered.priority.direction': '10' };
    }
  const elkNode = (id: string): ElkNode => {
    const node = byId.get(id);
    const passing = passPorts.get(id);
    if (node && loopVariables.has(id))
      return {
        id,
        ...size(node, true),
        layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
        ports: [{ id: joinPort(id), layoutOptions: { 'elk.port.side': 'NORTH' } }],
      };
    if (node && !regions.has(id))
      return {
        id,
        ...size(node, false),
        ...(passing
          ? {
              layoutOptions: {
                'elk.portConstraints': 'FIXED_ORDER',
                'elk.portLabels.placement': 'OUTSIDE',
              },
              ports: passing.map((port) => ({
                id: port.id,
                labels: [{ id: `${port.id}:name`, text: port.name, ...nameSize(port.name) }],
                layoutOptions: { 'elk.port.side': 'SOUTH' },
              })),
            }
          : {}),
      };
    const inside = children.get(id) ?? [];
    const args = inside.filter((c) => argBox(c) !== undefined).map((c) => byId.get(c)!);
    const loose = args.filter((a) => isNamed(a) && !lined.has(a.id)).map((a) => a.label);
    const names = [
      ...args.filter(isNamed).map((a) => a.label),
      ...edges.flatMap((e) => (e.bound && e.target === id ? [e.bound.role] : [])),
    ];
    const framed = frame(node ?? sections.get(id)!, names, loose);
    const { header, label = 0, minWidth, strip, portGap } = framed;
    const drawn = inside.filter((c) => argBox(c) === undefined);
    // ELK (0.11.1) places lines in groups, and keeps two groups only `nodeNode` apart, also
    // where ports meet: it has to be as wide as `portPort`. The nodes inside keep their own gap.
    const wideGap = portGap > NODE_GAP;
    // With INCLUDE_CHILDREN and `DOWN`, ELK (0.11.1) takes the minimum size of a box with
    // children as (height, width), and that of a box without as (width, height).
    const minimum = drawn.length > 0 ? [header, minWidth] : [minWidth, header];
    return {
      id,
      layoutOptions: {
        ...OPTIONS,
        'elk.padding': `[top=${header + strip + REGION_PAD},left=${REGION_PAD},bottom=${REGION_PAD},right=${Math.max(REGION_PAD, portGap + (framed.loose ?? 0))}]`,
        'elk.portConstraints': 'FIXED_SIDE',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${minimum.join(', ')})`,
        ...(portGap > 0 ? { 'elk.spacing.portPort': String(portGap) } : {}),
        ...(wideGap ? { 'elk.spacing.nodeNode': String(portGap) } : {}),
        ...(label > 0
          ? { 'elk.spacing.portsSurrounding': `[top=0,left=${label},bottom=0,right=0]` }
          : {}),
      },
      // Only ports some edge uses: ELK can fail on a box with ports nothing uses.
      ports: [
        ...[...(entryPorts.get(id) ?? [])].map((port) => ({
          id: port,
          layoutOptions: { 'elk.port.side': 'NORTH' },
        })),
        ...[...(exitPorts.get(id) ?? [])].map((port) => ({
          id: port,
          layoutOptions: { 'elk.port.side': 'SOUTH' },
        })),
      ],
      children: drawn.map((c) =>
        wideGap
          ? { ...elkNode(c), individualSpacings: { 'elk.spacing.nodeNode': String(NODE_GAP) } }
          : elkNode(c),
      ),
      edges: edgesIn.get(id) ?? [],
    };
  };
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: ROOT_OPTIONS,
    children: (children.get(undefined) ?? []).map(elkNode),
    edges: edgesIn.get(undefined) ?? [],
  };
  const placed = await elk.layout(graph);
  const boxes = new Map<string, Box>();
  const routes = new Map<string, Point[]>();
  /** Where ELK put each pass port's name. */
  const names = new Map<string, Box>();
  /** Where ELK splits edges sharing a port, by ELK edge. */
  const splits = new Map<string, Point[]>();
  /** Where each port is, by id: an argument's name goes beside its port. */
  const ports = new Map<string, Point>();
  const collect = (node: ElkNode): void => {
    for (const p of node.ports ?? []) {
      ports.set(p.id, { x: p.x ?? 0, y: p.y ?? 0 });
      const label = p.labels?.[0];
      if (label)
        names.set(p.id, {
          x: label.x ?? 0,
          y: label.y ?? 0,
          width: label.width ?? 0,
          height: label.height ?? 0,
        });
    }
    for (const child of node.children ?? []) {
      boxes.set(child.id, {
        x: child.x ?? 0,
        y: child.y ?? 0,
        width: child.width ?? 0,
        height: child.height ?? 0,
      });
      collect(child);
    }
    for (const edge of node.edges ?? []) {
      routes.set(edge.id, sectionPoints(edge));
      if (edge.junctionPoints?.length) splits.set(edge.id, edge.junctionPoints);
    }
  };
  collect(placed);
  const strips = new Map<string, StripName[]>();
  for (const node of model.nodes) {
    const box = argBox(node.id);
    if (box === undefined || !isNamed(node)) continue;
    const at = ports.get(argPort(box, node.id));
    const names = strips.get(box) ?? [];
    names.push({
      id: node.id,
      name: node.label,
      x: at && at.x,
      used: edges.some((e) => e.source === node.id),
    });
    strips.set(box, names);
  }
  // An edge through ports is several ELK edges, drawn as one.
  const pointsOf = (i: number): Point[] =>
    (pieces[i] ?? []).flatMap((id, k) => (routes.get(id) ?? []).slice(k === 0 ? 0 : 1));
  /** Where edges sharing a port part or meet: the split ELK reports nearest it, else the port itself. */
  const splitNear = (start: Point, ids: (string | undefined)[]): Point => {
    const candidates = ids.flatMap((id) => splits.get(id ?? '') ?? []);
    const distance = (p: Point) => Math.abs(p.x - start.x) + Math.abs(p.y - start.y);
    return candidates.reduce<Point>(
      (best, p) => (best === start || distance(p) < distance(best) ? { x: p.x, y: p.y } : best),
      start,
    );
  };
  const junctions = forks.map((f): Junction => {
    const start = ports.get(f.port) ?? pointsOf(f.edges[0]!)[0] ?? { x: 0, y: 0 };
    return {
      source: f.source,
      operand: f.operand,
      start,
      at: splitNear(
        start,
        f.edges.map((i) => pieces[i]?.[0]),
      ),
      name: names.get(f.port),
      edges: f.edges,
    };
  });
  const bounds: BoundName[] = [];
  const joining = new Map<string, number[]>();
  edges.forEach((e, i) => {
    const at = e.bound && ports.get(boundPort(e.target, e.bound.role));
    if (!e.bound || !at) return;
    bounds.push({
      box: e.target,
      role: e.bound.role,
      node: e.source,
      value: e.value,
      x: at.x,
      edge: i,
    });
    const { variable } = e.bound;
    joining.set(variable, [...(joining.get(variable) ?? []), i]);
  });
  const joins = [...joining].map(([variable, list]): Join => {
    const end = ports.get(joinPort(variable));
    const at =
      end && list.length > 1
        ? splitNear(
            end,
            list.map((i) => pieces[i]?.slice(-1)[0]),
          )
        : undefined;
    return { variable, at, edges: list };
  });
  return {
    width: placed.width ?? 0,
    height: placed.height ?? 0,
    boxes,
    regions,
    strips,
    sections,
    junctions,
    bounds,
    joins,
    edges: edges.map((e, i) => ({ ...e, points: pointsOf(i) })),
  };
}

function sectionPoints(edge: ElkExtendedEdge): Point[] {
  const section = edge.sections?.[0];
  if (!section) return [];
  return [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({
    x,
    y,
  }));
}
