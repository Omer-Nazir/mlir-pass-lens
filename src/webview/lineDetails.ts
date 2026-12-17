import type { GraphModel, GraphNode } from '../core/graph/graphModel';
import type { Layout, PlacedEdge } from './layout';
import { aboutMemref } from './aboutMemref';

/** A row of a line's box: an op or value at one end, the value that flows, or a note on the row before. */
export interface DetailRow {
  text: string;
  kind: 'end' | 'value' | 'note';
}

/**
 * What a line links, to read when its ends are off screen: the producer,
 * the value that flows, and each consumer, one row each, as
 *
 *     %r:2 = scf.for
 *       ↓ %r#0
 *     %out = arith.addf
 *
 * A line of several edges names every consumer, under each value it carries.
 */
export function lineDetails(
  model: Pick<GraphModel, 'nodes' | 'boxes'>,
  layout: Pick<Layout, 'edges' | 'regions'>,
  edges: Iterable<number>,
): DetailRow[] {
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const boxes = new Map(model.boxes.map((b) => [b.id, b]));
  const ops = {
    label: (id: string | undefined) =>
      id === undefined ? undefined : (nodes.get(id) ?? boxes.get(id))?.label,
    box: (id: string) => (nodes.get(id) ?? boxes.get(id))?.box,
  };
  /** Each producer's edges by the value they carry, in the order drawn. */
  const bySource = new Map<string, Map<string, PlacedEdge[]>>();
  for (const i of [...edges].sort((a, b) => a - b)) {
    const edge = layout.edges[i];
    if (!edge) continue;
    const values = bySource.get(edge.source) ?? new Map<string, PlacedEdge[]>();
    const value = valueOf(edge);
    values.set(value, [...(values.get(value) ?? []), edge]);
    bySource.set(edge.source, values);
  }
  const rows: DetailRow[] = [];
  for (const [source, values] of bySource) {
    const producer = nodes.get(source);
    const note = producer?.kind === 'argument' ? ownerOf(producer, ops) : undefined;
    rows.push(...end(producer?.label ?? source, note));
    for (const [value, list] of values) {
      rows.push({ text: `  ↓ ${value}`, kind: 'value' });
      const seen = new Set<string>();
      for (const edge of list) {
        const [text, note] = consumer(edge, nodes, ops, layout.regions);
        // Two edges of one value into one op are one consumer.
        const key = `${text}\n${note ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(...end(text, note));
      }
    }
  }
  return rows;
}

/** An end's row, and its note if it has one. */
function end(text: string, note: string | undefined): DetailRow[] {
  return note === undefined
    ? [{ text, kind: 'end' }]
    : [
        { text, kind: 'end' },
        { text: note, kind: 'note' },
      ];
}

/** What flows: a terminator passes on its operand; a memref's line says how it was changed. */
function valueOf(edge: PlacedEdge): string {
  return aboutMemref(edge) ?? edge.operand ?? edge.value;
}

/** The ops and boxes of a drawing: their labels, and the box each is drawn in. */
interface Ops {
  label(id: string | undefined): string | undefined;
  box(id: string): string | undefined;
}

/** Which op a region argument belongs to: its region's box. */
function ownerOf(argument: Pick<GraphNode, 'box'>, ops: Ops): string {
  const owner = ops.label(argument.box);
  return owner === undefined ? 'argument' : `argument of ${owner}`;
}

/**
 * What a line ends at, and a note where the op alone doesn't say: an open
 * region's argument or result, a loop's start, step or end, a value used
 * only inside a region, a memref going out of one or past its ops.
 */
function consumer(
  edge: PlacedEdge,
  nodes: ReadonlyMap<string, GraphNode>,
  ops: Ops,
  regions: ReadonlySet<string>,
): [string, string | undefined] {
  const target = nodes.get(edge.target);
  const label = target?.label ?? edge.target;
  if (edge.bound) return [label, `as its ${edge.bound.role}`];
  if (edge.kind === 'exit') return [edge.value, `result of ${label}`];
  if (target?.kind === 'argument') {
    const note = ownerOf(target, ops);
    // From further down: a terminator handing it back round the loop.
    const back = (nodes.get(edge.source)?.line ?? -1) > target.line;
    return [label, back ? `${note}, next iteration` : note];
  }
  if (edge.kind === 'capture') return [label, 'used in its region'];
  if (edge.kind === 'leave' && regions.has(edge.target)) {
    const inside = isInside(ops, edge.source, edge.target);
    return [label, inside ? 'out of its region' : 'past its region'];
  }
  return [label, undefined];
}

/** Whether a node is drawn in a box, at any depth. */
function isInside(ops: Ops, id: string, box: string): boolean {
  const seen = new Set<string>();
  for (let at = ops.box(id); at !== undefined && !seen.has(at); at = ops.box(at)) {
    if (at === box) return true;
    seen.add(at);
  }
  return false;
}
