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
  boxes: Map<string, Box>;
  edges: PlacedEdge[];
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

/** Places the model's nodes with ELK; `size` gives each node's box. */
export async function layoutGraph(
  model: GraphModel,
  size: (node: GraphNode) => { width: number; height: number },
  elk: Pick<ELK, 'layout'>,
): Promise<Layout> {
  const ids = new Set(model.nodes.map((n) => n.id));
  // Edges to nodes not in the model would make ELK throw.
  const edges = model.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: OPTIONS,
    children: model.nodes.map((node) => ({ id: node.id, ...size(node) })),
    edges: edges.map((e, i): ElkExtendedEdge => ({
      id: `e${i}`,
      sources: [e.source],
      targets: [e.target],
    })),
  };
  const placed = await elk.layout(graph);
  const boxes = new Map<string, Box>();
  for (const child of placed.children ?? []) {
    boxes.set(child.id, {
      x: child.x ?? 0,
      y: child.y ?? 0,
      width: child.width ?? 0,
      height: child.height ?? 0,
    });
  }
  const sections = new Map((placed.edges ?? []).map((e) => [e.id, sectionPoints(e)]));
  return {
    width: placed.width ?? 0,
    height: placed.height ?? 0,
    boxes,
    edges: edges.map((e, i) => ({ ...e, points: sections.get(`e${i}`) ?? [] })),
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
