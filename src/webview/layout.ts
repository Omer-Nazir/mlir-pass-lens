import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { EdgeKind, GraphModel, GraphNode } from '../core/graph/graphModel';

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export interface PlacedEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  value: string;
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
  /** Each open region's arguments, named in a strip under its header, by box. */
  strips: Map<string, StripName[]>;
}

/**
 * An argument named in its region's strip: beside the line that carries
 * its value (`x`, where the line crosses the box's top), or, with no line,
 * after the others.
 */
export interface StripName {
  id: string;
  name: string;
  x: number | undefined;
  /** Something inside the region uses it. */
  used: boolean;
}

/** A region box's header and the room around its body. */
export interface RegionFrame {
  header: number;
  /** The header's width: the box is never narrower. */
  minWidth: number;
  /** The strip naming the region's arguments, under the header; 0 without arguments. */
  strip: number;
  /** Least room between two lines crossing the box's top: an argument's name fits beside its line. */
  portGap: number;
}

/**
 * Data flows down. Thoroughness 1 more than halves layout time on real
 * dumps (wide graphs with long edges) for a layout about as compact.
 */
const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.layered.thoroughness': '1',
  'elk.spacing.nodeNode': '24',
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
 * splits, and two values never share a line. Results leave at the bottom,
 * one port per edge. Each argument has a port of its own at the top: the
 * value bound to it ends there, and its uses inside start there.
 */
const inPort = (id: string, value: string) => `${id}:in:${value}`;
const outPort = (id: string, edge: number) => `${id}:out:${edge}`;
const argPort = (id: string, argument: string) => `${id}:arg:${argument}`;

/**
 * Places the model's nodes with ELK; `size` gives each node's box. A node
 * that other shown nodes name as their parent is a region box around them:
 * its body's values leave through a port at its bottom, from which its
 * users are reached.
 */
export async function layoutGraph(
  model: GraphModel,
  size: (node: GraphNode) => { width: number; height: number },
  elk: Pick<ELK, 'layout'>,
  frame: (node: GraphNode, args: readonly GraphNode[]) => RegionFrame = (node) => ({
    header: 0,
    minWidth: size(node).width,
    strip: 0,
    portGap: 0,
  }),
): Promise<Layout> {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const children = new Map<string | undefined, GraphNode[]>();
  for (const node of model.nodes) {
    // A parent that isn't shown leaves the node at the top level.
    const parent = node.parent !== undefined && byId.has(node.parent) ? node.parent : undefined;
    const list = children.get(parent);
    if (list) list.push(node);
    else children.set(parent, [node]);
  }
  const regions = new Set([...children.keys()].filter((k): k is string => k !== undefined));
  const parentOf = (id: string): string | undefined => {
    const parent = byId.get(id)?.parent;
    return parent !== undefined && byId.has(parent) ? parent : undefined;
  };
  /** The node and its enclosing region boxes, innermost first. */
  const chain = (id: string): string[] => {
    const ids: string[] = [];
    for (let at: string | undefined = id; at !== undefined; at = parentOf(at)) ids.push(at);
    return ids;
  };
  const within = (id: string, region: string) => chain(id).includes(region);
  /** The boxes around a node, innermost first. */
  const enclosing = (id: string) => chain(id).slice(1);
  /** The box whose argument a node is: arguments of open regions are named in its strip, not drawn. */
  const argBox = (id: string): string | undefined => {
    const node = byId.get(id);
    const parent = parentOf(id);
    return node?.kind === 'argument' && parent !== undefined && regions.has(parent)
      ? parent
      : undefined;
  };

  // Edges to nodes not in the model would make ELK throw.
  const shown = model.edges.filter((e) => byId.has(e.source) && byId.has(e.target));
  // An operand or capture into an open box is drawn as the edge to what uses it inside.
  const edges = shown.filter(
    (e) =>
      !(
        (e.kind === 'capture' || e.kind === 'use') &&
        regions.has(e.target) &&
        shown.some(
          (o) => o.source === e.source && o.target !== e.target && within(o.target, e.target),
        )
      ),
  );
  /** Ports on a box's top for edges entering it, and on its bottom for edges leaving. */
  const entryPorts = new Map<string, Set<string>>();
  const exitPorts = new Map<string, Set<string>>();
  const port = (ports: Map<string, Set<string>>, box: string, id: string): string => {
    ports.set(box, (ports.get(box) ?? new Set()).add(id));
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
          ? port(exitPorts, e.source, outPort(e.source, i))
          : e.source;
    const target =
      targetBox !== undefined
        ? port(entryPorts, targetBox, argPort(targetBox, e.target))
        : leaving
          ? port(exitPorts, e.target, outPort(e.target, i))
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
        : enclosing(e.target);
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
    for (const box of down) piece(parentOf(box), port(entryPorts, box, inPort(box, e.source)));
    piece(down[down.length - 1] ?? common, target);
    return ids;
  });

  const elkNode = (node: GraphNode): ElkNode => {
    if (!regions.has(node.id)) return { id: node.id, ...size(node) };
    const args = (children.get(node.id) ?? []).filter((c) => argBox(c.id) !== undefined);
    const { header, minWidth, strip, portGap } = frame(node, args);
    return {
      id: node.id,
      layoutOptions: {
        ...OPTIONS,
        'elk.padding': `[top=${header + strip + REGION_PAD},left=${REGION_PAD},bottom=${REGION_PAD},right=${Math.max(REGION_PAD, portGap)}]`,
        'elk.portConstraints': 'FIXED_SIDE',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${minWidth}, ${header})`,
        ...(portGap > 0 ? { 'elk.spacing.portPort': String(portGap) } : {}),
      },
      // Only ports some edge uses: ELK can fail on a box with ports nothing uses.
      ports: [
        ...[...(entryPorts.get(node.id) ?? [])].map((id) => ({
          id,
          layoutOptions: { 'elk.port.side': 'NORTH' },
        })),
        ...[...(exitPorts.get(node.id) ?? [])].map((id) => ({
          id,
          layoutOptions: { 'elk.port.side': 'SOUTH' },
        })),
      ],
      children: (children.get(node.id) ?? [])
        .filter((c) => argBox(c.id) === undefined)
        .map(elkNode),
      edges: edgesIn.get(node.id) ?? [],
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
  const sections = new Map<string, Point[]>();
  /** Where each port is, by id: an argument's name goes beside its port. */
  const ports = new Map<string, Point>();
  const collect = (node: ElkNode): void => {
    for (const p of node.ports ?? []) ports.set(p.id, { x: p.x ?? 0, y: p.y ?? 0 });
    for (const child of node.children ?? []) {
      boxes.set(child.id, {
        x: child.x ?? 0,
        y: child.y ?? 0,
        width: child.width ?? 0,
        height: child.height ?? 0,
      });
      collect(child);
    }
    for (const edge of node.edges ?? []) sections.set(edge.id, sectionPoints(edge));
  };
  collect(placed);
  const strips = new Map<string, StripName[]>();
  for (const node of model.nodes) {
    const box = argBox(node.id);
    if (box === undefined) continue;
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
  return {
    width: placed.width ?? 0,
    height: placed.height ?? 0,
    boxes,
    regions,
    strips,
    // An edge through ports is several ELK edges, drawn as one.
    edges: edges.map((e, i) => ({
      ...e,
      points: (pieces[i] ?? []).flatMap((id, k) => (sections.get(id) ?? []).slice(k === 0 ? 0 : 1)),
    })),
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
