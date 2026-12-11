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
}

/** A region box's header and the room around its body. */
export interface RegionFrame {
  header: number;
  /** The header's width: the box is never narrower. */
  minWidth: number;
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

/** A region box's ports: operands come in at the top, results leave at the bottom. */
const inPort = (id: string) => `${id}:in`;
const outPort = (id: string) => `${id}:out`;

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
  frame: (node: GraphNode) => RegionFrame = (node) => ({ header: 0, minWidth: size(node).width }),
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
  /** Ports on a box's top for its bound arguments, one each, so each binding reads apart. */
  const bindPorts = new Map<string, string[]>();
  // Each edge goes in the innermost box holding both ends (ELK wants it there).
  const edgesIn = new Map<string | undefined, ElkExtendedEdge[]>();
  const add = (container: string | undefined, id: string, source: string, target: string) => {
    const edge: ElkExtendedEdge = { id, sources: [source], targets: [target] };
    const list = edgesIn.get(container);
    if (list) list.push(edge);
    else edgesIn.set(container, [edge]);
  };
  const innermost = (a: string, b: string) => enclosing(a).find((c) => enclosing(b).includes(c));
  edges.forEach((e, i) => {
    const owner = parentOf(e.target);
    if (e.kind === 'binding' && owner !== undefined && !within(e.source, owner)) {
      // Into the box through the argument's own port: the argument stays at the box's top.
      const port = `${owner}:bind:${e.target}`;
      bindPorts.set(owner, [...(bindPorts.get(owner) ?? []), port]);
      const from = regions.has(e.source) ? outPort(e.source) : e.source;
      add(innermost(e.source, owner), `e${i}`, from, port);
      add(owner, `e${i}:in`, port, e.target);
      return;
    }
    const fromBox = regions.has(e.source) && !within(e.target, e.source);
    const intoBox = regions.has(e.target) && !within(e.source, e.target);
    const leaving = e.kind === 'exit' && regions.has(e.target) && within(e.source, e.target);
    const source = fromBox ? outPort(e.source) : e.source;
    const target = leaving ? outPort(e.target) : intoBox ? inPort(e.target) : e.target;
    // From inside a box to its own port, the edge stays inside it.
    add(leaving ? e.target : innermost(e.source, e.target), `e${i}`, source, target);
  });

  const elkNode = (node: GraphNode): ElkNode => {
    if (!regions.has(node.id)) {
      // A region's arguments head its box.
      const first = node.kind === 'argument' && node.parent !== undefined && byId.has(node.parent);
      return {
        id: node.id,
        ...size(node),
        ...(first ? { layoutOptions: { 'elk.layered.layering.layerConstraint': 'FIRST' } } : {}),
      };
    }
    const { header, minWidth } = frame(node);
    return {
      id: node.id,
      layoutOptions: {
        ...OPTIONS,
        'elk.padding': `[top=${header + REGION_PAD},left=${REGION_PAD},bottom=${REGION_PAD},right=${REGION_PAD}]`,
        'elk.portConstraints': 'FIXED_SIDE',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${minWidth}, ${header})`,
      },
      ports: [
        { id: inPort(node.id), layoutOptions: { 'elk.port.side': 'NORTH' } },
        ...(bindPorts.get(node.id) ?? []).map((id) => ({
          id,
          layoutOptions: { 'elk.port.side': 'NORTH' },
        })),
        { id: outPort(node.id), layoutOptions: { 'elk.port.side': 'SOUTH' } },
      ],
      children: (children.get(node.id) ?? []).map(elkNode),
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
  const collect = (node: ElkNode): void => {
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
  return {
    width: placed.width ?? 0,
    height: placed.height ?? 0,
    boxes,
    regions,
    // A binding through a port is two ELK edges, drawn as one.
    edges: edges.map((e, i) => ({
      ...e,
      points: [...(sections.get(`e${i}`) ?? []), ...(sections.get(`e${i}:in`) ?? []).slice(1)],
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
