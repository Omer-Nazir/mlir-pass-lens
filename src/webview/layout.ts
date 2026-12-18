import type { ELK, ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import type {
  BoundRole,
  ContextBox,
  GraphEdge,
  GraphModel,
  GraphNode,
} from '../core/graph/graphModel';
import type { InsAndOuts } from '../core/graph/operandGroups';
import { branchesOf, isNear, type Trunk } from './branches';
import { type Cell, type CellContents, type CellPlans, type CellRow, cellPlans } from './cells';
import { type Detour, changeStub } from './detours';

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
  /** Where it leaves the line it shares with others, as an index into `points`: what is before is in `trunks`. */
  branch: number;
  /** It ends at another line that goes on: no arrowhead, but for a value a loop carries. */
  open: boolean;
  /** For a memref's line past the ops of a region: the point from which it is leaving, as an index into `points`. */
  leaves: number | undefined;
}

/** A dot where a value's line branches, or lines of a memref part or meet. */
export interface Dot {
  at: Point;
  /** One of them is about a change to a memref. */
  modified: boolean;
  /** The edges, as indices into `edges`. */
  edges: number[];
}

/** Text beside a line. */
export interface EdgeLabel {
  text: string;
  box: Box;
  /** The edges it is about, as indices into `edges`. */
  edges: number[];
}

export interface Layout {
  width: number;
  height: number;
  /** Every node's box, in the drawing's coordinates; a region box holds its children's. */
  boxes: Map<string, Box>;
  /** Region ops drawn as boxes around the nodes of their body; the model's own `boxes` are not among them. */
  regions: Set<string>;
  edges: PlacedEdge[];
  /** Each open region's arguments, named in a strip under its header, by box or section. */
  strips: Map<string, StripName[]>;
  /** The sections of open region boxes, by id; their boxes are in `boxes`. */
  sections: Map<string, Section>;
  /** The lines several edges share: a value leaves its op as one line, which branches to its uses. */
  trunks: Trunk[];
  /** The start, step and end of loops drawn with their variable, named in their strips too. */
  bounds: BoundName[];
  /** Where those lines join into the loop's variable. */
  joins: Join[];
  /** The lines out of the ops that modify a memref they don't return. */
  detours: Detour[];
  dots: Dot[];
  labels: EdgeLabel[];
  /** The groups of ops with `ins` and `outs`, along their top edges, by box: an open one's as its strip has them. */
  cells: Map<string, PlacedCells>;
  /** Where a value in several of an op's groups goes on from its line to the others. */
  forks: Fork[];
}

/** An op's groups, placed: its top edge, and where each group starts. */
export interface PlacedCells {
  y: number;
  cells: Cell[];
}

/** A branch of a value's line, from a dot just above the op it ends at, to another group of that op. */
export interface Fork {
  points: Point[];
  /** Its line's edge, as an index into `edges`. */
  edge: number;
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

/** The middle of a node's box, or where its name is in its region's strip; undefined where it isn't drawn. */
export function placeOf({ boxes, strips }: Layout, id: string): Point | undefined {
  const box = boxes.get(id);
  if (box) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  for (const [owner, names] of strips) {
    const name = names.find((n) => n.id === id);
    const around = name && boxes.get(owner);
    if (around) return { x: name.x ?? around.x, y: around.y };
  }
  return undefined;
}

/** Least room between two nodes side by side. */
const NODE_GAP = 24;

/**
 * Data flows down. Thoroughness 1 more than halves layout time on real
 * dumps (wide graphs with long edges) for a layout about as compact.
 */
/** How far apart ELK puts the nodes of one layer and the next. */
const LAYER_GAP = 36;
/** How far from a layer's nodes ELK bends the lines between them and the next layer, at least. */
const BEND_GAP = 16;
const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.layered.thoroughness': '1',
  'elk.spacing.nodeNode': String(NODE_GAP),
  'elk.layered.spacing.nodeNodeBetweenLayers': String(LAYER_GAP),
  'elk.layered.spacing.edgeNodeBetweenLayers': String(BEND_GAP),
};
/** One layout across region boxes, with every coordinate relative to the drawing. */
const ROOT_OPTIONS = {
  ...OPTIONS,
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.json.edgeCoords': 'ROOT',
  'elk.json.shapeCoords': 'ROOT',
};
/** With lines that run into the side of another one: that one is kept straight. */
const LINKED_OPTIONS = { 'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX' };
const STRAIGHT = { 'elk.layered.priority.straightness': '10' };
/** The names beside the lines from a node's bottom: each right of its line. */
const NAMED_PORTS = { 'elk.portLabels.placement': 'OUTSIDE ALWAYS_SAME_SIDE' };
const REGION_PAD = 12;
/** Beside the line from an op back to the top of a loop. */
/** Where a line runs into another one's side, its arrowhead stops short of it. */
const LINK_GAP = 1;
/** How far under an open op's strip its arguments' lines bend, at least. */
const STRIP_CLEAR = 4;
/** How far above an op a value in several of its groups forks. */
const FORK_RISE = 10;
/** Groups laid out for tests and other callers that measure no text. */
const PLAIN_CELLS = cellPlans({ measure: (text) => text.length * 7, lineHeight: 18 });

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
/** A value carried back to an earlier section comes in at its bottom, and up inside to its argument's line. */
const backPort = (id: string, argument: string) => `${id}:back:${argument}`;
/** A loop's start, step and end each come in through a port of their own, and join at one on its variable. */
const boundPort = (id: string, role: BoundRole) => `${id}:bound:${role}`;
const joinPort = (id: string) => `${id}:join`;
const sectionId = (box: string, index: number) => `${box}#${index}`;
/** A value used more than once, or one of an op's several results, leaves through a port of its own on the node's bottom. */
const passPort = (id: string, value: string) => `${id}:pass:${value}`;
/** A value's line ends in its group on an op with `ins` and `outs`, at a port of its own. */
const cellPort = (id: string, value: string) => `${id}:cell:${value}`;
/**
 * An open op with `ins` and `outs` has its strip as a node at the top of its box,
 * each argument's line coming in at the top and going on from the bottom: its
 * ports are fixed, so the lines keep the groups' order.
 */
const stripNode = (box: string) => `${box}:strip`;
const stripIn = (box: string, argument: string) => `${box}:strip-in:${argument}`;
const stripOut = (box: string, argument: string) => `${box}:strip-out:${argument}`;

/** The value an edge starts as: a memref modified under another name than its user's starts under that. */
const nameAtSource = (e: GraphEdge): string => e.as ?? e.value;
/** The value whose line an edge is part of: for a terminator's, the operand it passes on. */
const passedBy = (e: GraphEdge): string => e.operand ?? nameAtSource(e);

/** A port on a node's bottom, with the name shown beside the line from it. */
interface NamedPort {
  id: string;
  name: string | undefined;
}

/**
 * A point on a line, which ELK places as a tiny node: on a memref's line,
 * where changes made under its other names run into it; on a loop
 * argument's line, under the strip, where it parts to its uses, below where
 * the value carried round meets it.
 */
interface Tap {
  id: string;
  container: string | undefined;
  /** How many changes come in, each at a port of its own. */
  links: number;
}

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
  frame?: (
    node: GraphNode | ContextBox | Section,
    names: readonly string[],
    loose: readonly string[],
  ) => RegionFrame,
  nameSize?: (name: string) => { width: number; height: number },
  cellsOf?: CellPlans,
  insAndOuts: InsAndOuts = 'ordered',
): Promise<Layout> {
  const once = (places: Places) => layOutOnce(model, size, elk, frame, nameSize, cellsOf, places);
  if (insAndOuts !== 'grouped') return (await once({ kind: insAndOuts })).layout;
  // ELK orders an op's lines only when their places are free: it orders them first, and
  // that order is kept in each group.
  const free = await once({ kind: 'probe' });
  if (free.order.size === 0) return free.layout;
  return (await once({ kind: 'ordered', order: free.order })).layout;
}

/**
 * Where the lines into an op with `ins` and `outs` end: in their groups, in
 * operand order or in `order` (values by op); anywhere ELK puts them, with
 * the groups' room kept, to learn that order (`probe`); or with no groups.
 */
type Places =
  | { kind: 'ordered'; order?: ReadonlyMap<string, readonly string[]> }
  | { kind: 'probe' }
  | { kind: 'free' };

async function layOutOnce(
  model: GraphModel,
  size: (node: GraphNode, loopVariable: boolean) => { width: number; height: number },
  elk: Pick<ELK, 'layout'>,
  frame: (
    node: GraphNode | ContextBox | Section,
    names: readonly string[],
    loose: readonly string[],
  ) => RegionFrame = (node) => ({
    header: 0,
    minWidth: 'kind' in node ? size(node, false).width : 0,
    strip: 0,
    portGap: 0,
  }),
  /** A value's name: ELK keeps room for it beside its line. */
  nameSize: (name: string) => { width: number; height: number } = () => ({ width: 0, height: 0 }),
  cellsOf: CellPlans = PLAIN_CELLS,
  places: Places = { kind: 'ordered' },
): Promise<{ layout: Layout; order: Map<string, string[]> }> {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  /** The ops that are only boxes. */
  const contexts = new Map(model.boxes.map((b) => [b.id, b]));
  const opOf = (id: string): GraphNode | ContextBox | undefined => byId.get(id) ?? contexts.get(id);
  /** The box (or section) holding each node, and the box holding each section. */
  const parents = new Map<string, string | undefined>();
  const sections = new Map<string, Section>();
  const placing = [...model.boxes, ...model.nodes];
  for (const node of placing) {
    // A box the model doesn't have leaves the node at the top level.
    let parent = node.box !== undefined && opOf(node.box) ? node.box : undefined;
    const names = parent === undefined ? undefined : opOf(parent)!.sections;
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
    ...placing.map((n) => n.id),
  ];
  for (const id of ids) {
    const parent = parents.get(id);
    const list = children.get(parent);
    if (list) list.push(id);
    else children.set(parent, [id]);
  }
  const containers = new Set([...children.keys()].filter((k): k is string => k !== undefined));
  const regions = new Set([...containers].filter((id) => opOf(id) !== undefined));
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
  const edges = shown.filter((e) => {
    if (e.bound || !regions.has(e.target)) return true;
    if (e.kind === 'capture' || e.kind === 'use')
      return !shown.some(
        (o) =>
          o !== e &&
          o.source === e.source &&
          (o.target === e.target ? o.kind === 'leave' : within(o.target, e.target)),
      );
    if ((e.kind === 'memory' || e.kind === 'next') && !within(e.source, e.target))
      return !shown.some(
        (o) =>
          o.kind === e.kind &&
          o.source === e.source &&
          o.value === e.value &&
          o.target !== e.target &&
          within(o.target, e.target),
      );
    return true;
  });
  const lined = new Set(edges.flatMap((e) => [e.source, e.target]));
  /**
   * Whether a strip names an argument. Opening a region shows all of its arguments, and nothing
   * shown uses one without a line; in any other region, each was shown for itself.
   */
  const isNamed = (node: GraphNode) =>
    lined.has(node.id) || node.focus || node.pinned || byId.get(node.box ?? '')?.region !== 'open';
  /** The arguments a box's strip names. */
  const namedIn = (id: string): GraphNode[] =>
    (children.get(id) ?? [])
      .filter((c) => argBox(c) === id)
      .map((c) => byId.get(c)!)
      .filter(isNamed);
  /** Open ops with `ins` and `outs`: the groups of their strip, and where each argument's line is in it. */
  const stripRows = new Map<string, { row: CellRow; at: Map<string, number> }>();
  /**
   * ELK keeps a whole layer's gap under a strip node, where a box's other strips have only
   * its padding. The node is shorter than the strip, so the ops under it sit higher, but only
   * so much: ELK bends lines below the node, and they must bend below the strip, not across
   * its names.
   */
  const stripNodeHeight = Math.max(1, cellsOf.stripHeight - (BEND_GAP - STRIP_CLEAR));
  for (const id of regions) {
    if (!opOf(id)?.operandGroups) continue;
    const args = namedIn(id);
    const of = (group: 'ins' | 'outs' | undefined) => args.filter((a) => a.argumentGroup === group);
    const groups = { ins: of('ins'), outs: of('outs'), other: of(undefined) };
    const row = cellsOf.strip({
      ins: groups.ins.map((a) => a.label),
      outs: groups.outs.map((a) => a.label),
      other: groups.other.map((a) => a.label),
    });
    const at = new Map<string, number>();
    for (const group of ['ins', 'outs', 'other'] as const)
      groups[group].forEach((a, k) => at.set(a.id, row.at[group][k]!));
    stripRows.set(id, { row, at });
  }
  /** The box whose strip node an argument's lines go through, if it has one. */
  const stripBoxOf = (id: string): string | undefined => {
    const box = argBox(id);
    return box !== undefined && stripRows.get(box)?.at.has(id) ? box : undefined;
  };
  /**
   * For a value an `scf.for` carries round from inside to its argument: the loop's box. Its
   * line goes up inside to the argument's port, which ELK takes as outside the box's children:
   * no cycle among them. An argument carried on unchanged goes round from its own line. A
   * while loop's arguments are its sections', which its lines already go between inside.
   */
  const carriedIn = (e: GraphEdge): string | undefined => {
    const box = e.kind === 'carry' ? argBox(e.target) : undefined;
    if (box === undefined || !regions.has(box) || stripBoxOf(e.target) !== undefined)
      return undefined;
    const fromInside = within(e.source, box) && argBox(e.source) !== box;
    return fromInside || e.source === e.target ? box : undefined;
  };
  /**
   * For a value carried back from a later section of a loop to an argument of an earlier one
   * (from an `scf.while`'s `do` to its `before`) that something there uses: that section. Its
   * line goes up inside the loop's box, in at the section's bottom and up inside it, and meets
   * the argument's line under the strip, before that parts to its uses, as a for loop's does.
   * One nothing uses has no line there to meet: it ends at the argument's name, on the top.
   */
  const carriedBack = (e: GraphEdge): string | undefined => {
    const box = e.kind === 'carry' ? argBox(e.target) : undefined;
    const section = box === undefined ? undefined : sections.get(box);
    if (!section || !edges.some((o) => o.source === e.target)) return undefined;
    const from = enclosing(e.source).flatMap((b) => {
      const around = sections.get(b);
      return around?.owner === section.owner ? [around] : [];
    })[0];
    return from && from.index > section.index ? box : undefined;
  };
  /** The edges each value leaves a node by, its results' in their order. */
  const leavingBy = new Map<string, Map<string, number[]>>();
  edges.forEach((e, i) => {
    const values = leavingBy.get(e.source) ?? new Map<string, number[]>();
    values.set(passedBy(e), [...(values.get(passedBy(e)) ?? []), i]);
    leavingBy.set(e.source, values);
  });
  for (const [id, values] of leavingBy) {
    const order = byId.get(id)!.types.map((t) => t.name);
    const sorted = [...values].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    leavingBy.set(id, new Map(sorted));
  }
  /** Whether a value is one of several results of an op: its name then tells its line apart. */
  const isOneOfSeveral = (source: string, value: string): boolean => {
    const { types } = byId.get(source)!;
    return types.length > 1 && types.some((t) => t.name === value);
  };
  // A value leaves its node once, through a port of its own: ELK runs its edges together from
  // there. So does one a terminator passes two ways (out to the result, and back round the loop
  // or on into a while loop's body), named too, and a memref an op returns that was used under
  // that name and another. A change to a memref leaves with the memref's other lines, so that
  // it can part from them at a dot instead of running along one of them.
  /** The port each edge leaves its node through; none for the only edge of a value without a name. */
  const portOf = new Map<number, string>();
  /** The ports on each node's bottom. */
  const passPorts = new Map<string, NamedPort[]>();
  /** The ports changes to memrefs leave their ops by: the op and the memref, by port. */
  const changePorts = new Map<string, { node: string; name: string }>();
  /** ELK spreads the ports on a node's bottom evenly: each name fits before the next one's line. */
  const bottomWidth = (id: string, width: number): number => {
    const passing = passPorts.get(id) ?? [];
    const named = passing.flatMap(({ name }) => (name === undefined ? [] : [nameSize(name).width]));
    return named.length < 2 ? width : Math.max(width, Math.max(...named) * (passing.length + 1));
  };
  /** Closed ops with `ins` and `outs`: the groups along their top edge, and where each value's lines end on it. */
  const tops = new Map<string, { row: CellRow; ends: Map<string, number[]> }>();
  const grouped = (node: GraphNode, width: number): void => {
    const groups = node.operandGroups;
    if (!groups || places.kind === 'free') return;
    const seen = places.kind === 'ordered' ? places.order?.get(node.id) : undefined;
    // In the order ELK chose; a value it didn't place keeps its operand's place.
    const rank = (value: string) => {
      const k = seen?.indexOf(value) ?? -1;
      return k === -1 ? Infinity : k;
    };
    const ordered = (values: string[]) =>
      seen ? [...values].sort((a, b) => rank(a) - rank(b)) : values;
    const into = [...new Set(edges.flatMap((e) => (e.target === node.id ? [e.value] : [])))];
    const has = (value: string) => into.includes(value);
    const inGroup = new Set([...groups.ins, ...groups.outs, ...groups.other]);
    // Values in no group (used in its regions) end with the operands in neither.
    const contents: CellContents = {
      ins: ordered(groups.ins.filter(has)),
      outs: ordered(groups.outs.filter(has)),
      other: ordered([...groups.other.filter(has), ...into.filter((v) => !inGroup.has(v))]),
    };
    const row = cellsOf.top(contents, width);
    const ends = new Map<string, number[]>();
    for (const group of ['ins', 'outs', 'other'] as const)
      contents[group].forEach((value, k) =>
        ends.set(value, [...(ends.get(value) ?? []), row.at[group][k]!]),
      );
    tops.set(node.id, { row, ends });
  };
  /** A node's box: a closed op with `ins` and `outs` is as wide as their lines need. */
  const sizeOf = (node: GraphNode, loopVariable: boolean) => {
    const { width, height } = size(node, loopVariable);
    const top = tops.get(node.id)?.row;
    return { width: top ? top.width : width, height };
  };
  for (const node of model.nodes) {
    const { id } = node;
    if (regions.has(id) || argBox(id) !== undefined) continue;
    const values = leavingBy.get(id) ?? new Map<string, number[]>();
    for (const [value, list] of values) {
      const isPassed = list.length > 1 && edges[list[0]!]!.operand !== undefined;
      const isResult = isOneOfSeveral(id, value) && list.some((i) => edges[i]!.kind !== 'memory');
      // A change to a memref is a line of its own, named, apart from the op's results: on an op
      // that makes one, every value leaves through a port of its own.
      const isChange = node.modifies.includes(value);
      // An op with `ins` and `outs` has its ports fixed, and ELK puts a line without a port of
      // its own at the corner: here each value leaves through one, spread as on any other op.
      // So does a value carried round inside a loop: ELK would start its line up from the op's top.
      const isCarried = list.some((i) => carriedIn(edges[i]!) !== undefined);
      const own = node.modifies.length > 0 || isCarried || node.operandGroups !== undefined;
      if (list.length < 2 && !isResult && !own) continue;
      const port = passPort(id, value);
      const name = isPassed || isResult || isChange ? value : undefined;
      passPorts.set(id, [...(passPorts.get(id) ?? []), { id: port, name }]);
      if (isChange) changePorts.set(port, { node: id, name: value });
      for (const i of list) portOf.set(i, port);
    }
    grouped(node, bottomWidth(id, size(node, false).width));
  }
  /**
   * Ports on a box's top for edges entering it, and on its bottom for edges leaving, or coming
   * back into a section from a later one.
   */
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
  /** The same line, drawn for several edges. */
  const sharedPieces = new Map<string, string>();
  /** Where each ELK edge starts, and where it leads. */
  const pieceFrom = new Map<string, string>();
  const pieceInto = new Map<string, string>();
  const add = (
    container: string | undefined,
    id: string,
    source: string,
    target: string,
    { shared = false, ...more }: Partial<ElkExtendedEdge> & { shared?: boolean } = {},
  ): string => {
    const key = `${source}>${target}`;
    const known = shared ? sharedPieces.get(key) : undefined;
    if (known !== undefined) return known;
    if (shared) sharedPieces.set(key, id);
    pieceInto.set(id, target);
    pieceFrom.set(id, source);
    const edge: ElkExtendedEdge = { id, sources: [source], targets: [target], ...more };
    const list = edgesIn.get(container);
    if (list) list.push(edge);
    else edgesIn.set(container, [edge]);
    return id;
  };

  const isLeaving = (e: GraphEdge) =>
    (e.kind === 'exit' || e.kind === 'leave' || e.kind === 'memory') &&
    regions.has(e.target) &&
    within(e.source, e.target);
  /** A memref's line into a region, past its ops and out again. */
  const isPassing = (e: GraphEdge) =>
    e.kind === 'leave' && regions.has(e.target) && !within(e.source, e.target);
  /** The box (or section) a line that leaves one does so from, or passes through. */
  const leftFrom = (e: GraphEdge): string => {
    const id = isPassing(e) ? sectionId(e.target, e.section ?? 0) : parentOf(e.source)!;
    return containers.has(id) ? id : e.target;
  };
  /** The line of the name a change under another one is used by, or that the next iteration starts from. */
  const lineFor = (e: GraphEdge): number | undefined => {
    const leaving = isLeaving(e);
    const found = edges.findIndex(
      (o) =>
        o.target === e.target &&
        o.value === e.value &&
        !o.bound &&
        (leaving
          ? o.kind === 'leave' && leftFrom(o) === leftFrom(e)
          : o.kind !== 'next' && o.kind !== 'leave' && o.kind !== 'exit' && o.as === undefined),
    );
    return found === -1 ? undefined : found;
  };

  /** The names of an open box's results, by port. */
  const exitNames = new Map<string, string>();
  const startOf = (i: number): string => {
    const e = edges[i]!;
    const box = argBox(e.source);
    if (box !== undefined && stripBoxOf(e.source) !== undefined) return stripOut(box, e.source);
    if (box !== undefined) return port(entryPorts, box, argPort(box, e.source));
    if (regions.has(e.source) && !within(e.target, e.source)) {
      const value = nameAtSource(e);
      const id = port(exitPorts, e.source, resultPort(e.source, value));
      if (e.kind !== 'memory' && isOneOfSeveral(e.source, value)) exitNames.set(id, value);
      return id;
    }
    return portOf.get(i) ?? e.source;
  };
  /** What a line into a box is the line of: its port there is one for all of these. */
  const originOf = (e: GraphEdge): string => `${e.source}:${passedBy(e)}`;

  // Changes made under other names run into the line of the name used, in the box they
  // are made in. Uses with the same line and the same changes share one point for it.
  const tapsIn = new Map<string | undefined, Tap[]>();
  const tapsOf = new Map<number, Map<string | undefined, Tap>>();
  /** The edges drawn into another's side, with the port there. */
  const linked = new Map<number, { tap: Tap; port: string }>();
  const changesInto = new Map<
    string,
    { line: number; container: string | undefined; edges: number[] }
  >();
  edges.forEach((e, i) => {
    const line = e.kind === 'memory' && e.as !== undefined ? lineFor(e) : undefined;
    if (line === undefined) return;
    const container = parentOf(e.source);
    const key = `${line}>${container}`;
    const known = changesInto.get(key);
    if (known) known.edges.push(i);
    else changesInto.set(key, { line, container, edges: [i] });
  });
  const tapByKey = new Map<string, Tap>();
  for (const { line, container, edges: list } of changesInto.values()) {
    const starts = list.map(startOf);
    const key = [startOf(line), edges[line]!.value, container, ...[...starts].sort()].join('>');
    let tap = tapByKey.get(key);
    if (!tap) {
      tap = { id: `tap:${tapByKey.size}`, container, links: starts.length };
      tapByKey.set(key, tap);
      tapsIn.set(container, [...(tapsIn.get(container) ?? []), tap]);
    }
    const all = tapsOf.get(line) ?? new Map<string | undefined, Tap>();
    all.set(container, tap);
    tapsOf.set(line, all);
    const order = [...starts].sort();
    list.forEach((i, n) =>
      linked.set(i, { tap, port: `${tap.id}:link:${order.indexOf(starts[n]!)}` }),
    );
  }
  /**
   * By argument, the point on its line, under the strip, where it parts to its uses. The value
   * carried round meets the line above it, so before any of them: ELK runs lines from one port
   * together as it likes, and could have the carried line meet it past where one parts.
   */
  const merges = new Map<string, Tap>();
  /**
   * Those of them a value carried back into a section meets: in the section's first layer,
   * right under the strip. That line comes up into the point from below, and ELK would
   * otherwise put it down beside the uses, far under the strip.
   */
  const underStrip = new Set<string>();
  /**
   * By edge, for an argument of a later section carried back unchanged: the point under that
   * section's strip its line leaves the argument's from. ELK runs a line from a box's top
   * port to its bottom one round the box, outside.
   */
  const passedBack = new Map<number, Tap>();
  edges.forEach((e, i) => {
    const back = carriedBack(e);
    const from = back === undefined ? undefined : argBox(e.source);
    if (from !== undefined) {
      const tap: Tap = { id: `tap:${from}:${e.source}:${i}`, container: from, links: 0 };
      tapsIn.set(from, [...(tapsIn.get(from) ?? []), tap]);
      passedBack.set(i, tap);
    }
    const box = carriedIn(e) ?? back;
    if (box === undefined || merges.has(e.target) || !edges.some((o) => o.source === e.target))
      return;
    // A value carried back into a section comes into the point's top too, beside its argument.
    const tap: Tap = { id: `tap:${box}:${e.target}`, container: box, links: back ? 1 : 0 };
    tapsIn.set(box, [...(tapsIn.get(box) ?? []), tap]);
    merges.set(e.target, tap);
    if (back !== undefined) underStrip.add(tap.id);
  });
  /**
   * By loop and line into it, the point under the loop's top where the line parts, for a
   * change read by the next iteration: it comes round to meet the line above that point. ELK
   * runs lines from one port together as it likes, and could take it down along one of them.
   */
  const entries = new Map<string, Tap>();
  for (const e of edges) {
    const loop = e.kind === 'next' ? e.loop : undefined;
    const line = loop !== undefined && regions.has(loop) ? lineFor(e) : undefined;
    if (loop === undefined || line === undefined || within(edges[line]!.source, loop)) continue;
    const key = `${loop}>${originOf(edges[line]!)}`;
    if (entries.has(key)) continue;
    const tap: Tap = { id: `tap:${loop}:entry:${entries.size}`, container: loop, links: 0 };
    tapsIn.set(loop, [...(tapsIn.get(loop) ?? []), tap]);
    entries.set(key, tap);
  }

  /** Where each line crosses the top of the boxes around its end. */
  const entered = new Map<number, Map<string, string>>();
  /** Each drawn edge's ELK edges, in order from source to target. */
  const pieces: string[][] = edges.map(() => []);
  /** The edges that end where another line goes on. */
  const joined = new Set<number>();
  /** The values carried back into a section, with the point on the argument's line they meet above. */
  const meeting = new Map<number, Tap>();
  const route = (i: number): void => {
    const e = edges[i]!;
    const ids = pieces[i]!;
    const nextId = () => (ids.length === 0 ? `e${i}` : `e${i}:${ids.length}`);
    const own = originOf(e);
    let origin = own;
    let from = startOf(i);
    const piece = (container: string | undefined, to: () => string, shared = false): void => {
      const tap = tapsOf.get(i)?.get(container);
      const straight = tap ? { layoutOptions: STRAIGHT } : {};
      if (tap) {
        ids.push(add(container, nextId(), from, `${tap.id}:in`, { shared: true, ...straight }));
        from = `${tap.id}:out`;
        origin = tap.id;
      }
      const target = to();
      ids.push(add(container, nextId(), from, target, { shared, ...straight }));
      from = target;
    };
    const link = linked.get(i);
    if (link) {
      ids.push(add(link.tap.container, nextId(), from, link.port, { shared: true }));
      return;
    }
    // An argument's line goes down to where the value carried round meets it, and parts there.
    const merge = merges.get(e.source);
    const mergeBox = merge?.container;
    if (merge && mergeBox !== undefined && from === argPort(mergeBox, e.source)) {
      const opts = { shared: true, layoutOptions: STRAIGHT };
      ids.push(add(mergeBox, nextId(), from, `${merge.id}:in`, opts));
      from = `${merge.id}:out`;
    }
    // Carried back into an earlier section: out of the later one, up inside the loop's box, in
    // at the earlier one's bottom and up to the argument's line. Into its top, it would meet
    // that line above the strip.
    const back = carriedBack(e);
    const backTap = back === undefined ? undefined : merges.get(e.target);
    const owner = back === undefined ? undefined : parentOf(back);
    if (back !== undefined && backTap && owner !== undefined) {
      const passing = passedBack.get(i);
      if (passing) {
        ids.push(add(passing.container, nextId(), from, `${passing.id}:in`));
        from = `${passing.id}:out`;
      }
      const out = enclosing(e.source);
      for (const box of out.slice(0, out.indexOf(owner)))
        piece(box, () => port(exitPorts, box, outPort(box, i)));
      piece(owner, () => port(exitPorts, back, backPort(back, e.target)));
      piece(back, () => `${backTap.id}:link:0`);
      meeting.set(i, backTap);
      return;
    }
    const targetBox = argBox(e.target);
    const leaving = isLeaving(e);
    const passing = isPassing(e);
    // The boxes around each end; a box's out-port is inside it for an edge leaving through it,
    // and an argument's port is on its box, outside it for the value coming in.
    let around = enclosing(e.source);
    const aroundTarget = leaving
      ? chain(e.target)
      : passing
        ? chain(leftFrom(e))
        : targetBox !== undefined
          ? enclosing(targetBox)
          : enclosing(e.bound?.variable ?? e.target);
    const carried = carriedIn(e);
    const loop = carried ?? around.find((box) => box === e.loop);
    if (loop !== undefined) {
      // Round to the top of the loop: there its line from outside goes on, if it has one. A
      // value the loop carries goes on as its argument's line, which starts at its port.
      const line = lineFor(e);
      const at =
        carried !== undefined
          ? port(entryPorts, loop, argPort(loop, e.target))
          : line === undefined
            ? undefined
            : entered.get(line)?.get(loop);
      const back = at ?? port(entryPorts, loop, inPort(loop, `next:${own}:${e.value}`));
      for (const box of around.slice(0, around.indexOf(loop)))
        piece(box, () => port(exitPorts, box, outPort(box, i)));
      // Through the point where changes to a memref run into it, if it has one.
      if (carried !== undefined) piece(loop, () => back, true);
      else ids.push(add(loop, nextId(), from, back, { shared: true }));
      if (at !== undefined) {
        // An argument nothing uses has no line to meet: the carried one ends at its name.
        if (carried === undefined || edges.some((o) => o.source === e.target)) joined.add(i);
        return;
      }
      from = back;
      origin = `next:${own}`;
      around = chain(loop);
    }
    const intoBox = !passing && regions.has(e.target) && !within(e.source, e.target);
    const result = () => port(exitPorts, e.target, resultPort(e.target, e.value));
    const target = (): string => {
      if (targetBox !== undefined) return port(entryPorts, targetBox, argPort(targetBox, e.target));
      if (leaving) return result();
      if (e.bound) return joinPort(e.bound.variable);
      if (intoBox) return port(entryPorts, e.target, inPort(e.target, origin));
      return tops.has(e.target) ? cellPort(e.target, e.value) : e.target;
    };
    const common = around.find((box) => aroundTarget.includes(box));
    const up = common === undefined ? around : around.slice(0, around.indexOf(common));
    const down = (
      common === undefined ? aroundTarget : aroundTarget.slice(0, aroundTarget.indexOf(common))
    ).reverse();
    // ELK fails on some edges that cross a box's border: every crossing is through a port.
    for (const box of up) piece(box, () => port(exitPorts, box, outPort(box, i)));
    for (const box of down) {
      const isBound = e.bound !== undefined && box === e.target;
      // Into a box, a value's uses in it are one line: it parts inside.
      piece(
        parentOf(box),
        () => {
          const through = isBound ? boundPort(box, e.bound!.role) : inPort(box, origin);
          entered.set(i, (entered.get(i) ?? new Map<string, string>()).set(box, through));
          return port(entryPorts, box, through);
        },
        !isBound,
      );
      const entry = isBound ? undefined : entries.get(`${box}>${origin}`);
      if (entry) {
        const opts = { shared: true, layoutOptions: STRAIGHT };
        ids.push(add(box, nextId(), from, `${entry.id}:in`, opts));
        from = `${entry.id}:out`;
      }
    }
    const last = down[down.length - 1] ?? common;
    const strip = leaving || passing ? undefined : stripBoxOf(e.target);
    if (passing && last !== undefined && last !== e.target) {
      piece(last, () => port(exitPorts, last, outPort(last, i)));
      piece(e.target, result);
    } else if (strip !== undefined)
      // Straight to the argument's place in the strip, across the box's top: ELK orders a
      // box's own ports as it likes, so lines through one could cross between it and the strip.
      piece(last, () => stripIn(strip, e.target));
    else piece(last, passing ? result : target);
  };
  // The next iteration's go to where the others enter the loop.
  edges.forEach((e, i) => e.kind !== 'next' && route(i));
  edges.forEach((e, i) => e.kind === 'next' && route(i));
  const options = tapByKey.size > 0 ? { ...OPTIONS, ...LINKED_OPTIONS } : OPTIONS;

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
        edge.layoutOptions = {
          ...edge.layoutOptions,
          'elk.layered.priority.direction': '10',
        };
    }
  const north = { layoutOptions: { 'elk.port.side': 'NORTH' } };
  const south = { layoutOptions: { 'elk.port.side': 'SOUTH' } };
  const bottomPort = ({ id, name }: NamedPort): ElkPort => ({
    id,
    ...(name !== undefined && { labels: [{ id: `${id}:name`, text: name, ...nameSize(name) }] }),
    ...south,
  });
  const tapNode = (tap: Tap): ElkNode => ({
    id: tap.id,
    width: 2,
    height: 2,
    layoutOptions: {
      'elk.portConstraints': 'FIXED_SIDE',
      ...(underStrip.has(tap.id) && { 'elk.layered.layering.layerConstraint': 'FIRST' }),
    },
    ports: [
      { id: `${tap.id}:in`, ...north },
      ...Array.from({ length: tap.links }, (_, n) => ({ id: `${tap.id}:link:${n}`, ...north })),
      { id: `${tap.id}:out`, ...south },
    ],
  });
  const elkNode = (id: string): ElkNode => {
    const node = byId.get(id);
    const passing = passPorts.get(id) ?? [];
    if (node && !regions.has(id)) {
      const isVariable = loopVariables.has(id);
      const { width, height } = sizeOf(node, isVariable);
      const top = tops.get(id);
      if (top) {
        // Each line ends where its group has it, so ELK places the producers to suit.
        const ends = [...top.ends].map(([value, [x = 0]]) => ({ id: cellPort(id, value), x }));
        return {
          id,
          width,
          height,
          layoutOptions: {
            'elk.portConstraints': places.kind === 'probe' ? 'FIXED_SIDE' : 'FIXED_POS',
            ...NAMED_PORTS,
          },
          ports: [
            ...ends.map(({ id: port, x }) => ({ id: port, x, y: 0, ...north })),
            ...passing.map((p, k) => ({
              ...bottomPort(p),
              x: (width * (k + 1)) / (passing.length + 1),
              y: height,
            })),
          ],
        };
      }
      const ports = [
        ...(isVariable ? [{ id: joinPort(id), ...north }] : []),
        ...passing.map(bottomPort),
      ];
      // ELK keeps the lines into a node with its ports in order where they first came, so an
      // op that modifies a memref, which always has ports, lets ELK order them all.
      const order = node.modifies.length > 0 ? 'FIXED_SIDE' : 'FIXED_ORDER';
      return {
        id,
        width: bottomWidth(id, width),
        height,
        ...(ports.length > 0 && {
          layoutOptions: { 'elk.portConstraints': order, ...NAMED_PORTS },
          ports,
        }),
      };
    }
    const inside = children.get(id) ?? [];
    const stripRow = stripRows.get(id);
    // A strip node names its arguments itself.
    const args = stripRow ? [] : namedIn(id);
    const loose = args.filter((a) => !lined.has(a.id)).map((a) => a.label);
    const names = [
      ...args.map((a) => a.label),
      ...edges.flatMap((e) => (e.bound && e.target === id ? [e.bound.role] : [])),
    ];
    const framed = frame(opOf(id) ?? sections.get(id)!, names, loose);
    const { header, label = 0, minWidth, portGap } = framed;
    // A strip node is the first thing in the box, right under its header, where the strip is drawn.
    const top = stripRow ? header : header + framed.strip + REGION_PAD;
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
        ...options,
        'elk.padding': `[top=${top},left=${REGION_PAD},bottom=${REGION_PAD},right=${Math.max(REGION_PAD, portGap + (framed.loose ?? 0))}]`,
        // ELK (0.11.1) fails on a line into a box without a port when the box's ports have
        // fixed sides: lines into a strip node cross the box's top that way.
        'elk.portConstraints': stripRow ? 'FREE' : 'FIXED_SIDE',
        ...NAMED_PORTS,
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
        ...[...(exitPorts.get(id) ?? [])].map((port) =>
          bottomPort({ id: port, name: exitNames.get(port) }),
        ),
      ],
      children: [
        ...drawn.map(elkNode),
        ...(tapsIn.get(id) ?? []).map(tapNode),
        ...(stripRow ? [stripElkNode(id, stripRow)] : []),
      ].map((child) =>
        wideGap
          ? { ...child, individualSpacings: { 'elk.spacing.nodeNode': String(NODE_GAP) } }
          : child,
      ),
      edges: [...(edgesIn.get(id) ?? []), ...(stripRow ? holdUnder(id, drawn) : [])],
    };
  };
  const stripElkNode = (id: string, { row, at }: { row: CellRow; at: Map<string, number> }) => ({
    id: stripNode(id),
    width: row.width,
    height: stripNodeHeight,
    layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
    ports: [...at].flatMap(([argument, x]) => [
      { id: stripIn(id, argument), x, y: 0, ...north },
      { id: stripOut(id, argument), x, y: stripNodeHeight, ...south },
    ]),
  });
  /**
   * Edges from a box's strip node to the plain nodes in it that no line leads to:
   * none of them is placed beside the strip, over it.
   */
  const holdUnder = (id: string, drawn: readonly string[]): ElkExtendedEdge[] => {
    const into = new Set(
      (edgesIn.get(id) ?? []).flatMap((e) =>
        e.targets.map((t) => drawn.find((d) => t === d || t.startsWith(`${d}:`))),
      ),
    );
    return drawn
      .filter((d) => !into.has(d) && !regions.has(d) && !tops.has(d))
      .map((d) => ({ id: `${stripNode(id)}:hold:${d}`, sources: [stripNode(id)], targets: [d] }));
  };
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: { ...ROOT_OPTIONS, ...options },
    children: [
      ...(children.get(undefined) ?? []).map(elkNode),
      ...(tapsIn.get(undefined) ?? []).map(tapNode),
    ],
    edges: edgesIn.get(undefined) ?? [],
  };
  const placed = await elk.layout(graph);
  const boxes = new Map<string, Box>();
  const routes = new Map<string, Point[]>();
  /** Where ELK put the name of each port that has one. */
  const names = new Map<string, { text: string; box: Box }>();
  /** Where ELK splits edges sharing a port, by ELK edge. */
  const splits = new Map<string, Point[]>();
  /** Where each port is, by id: an argument's name goes beside its port. */
  const ports = new Map<string, Point>();
  const boxOf = ({ x = 0, y = 0, width = 0, height = 0 }: Partial<Box>): Box => ({
    x,
    y,
    width,
    height,
  });
  const collect = (node: ElkNode): void => {
    for (const p of node.ports ?? []) {
      ports.set(p.id, { x: p.x ?? 0, y: p.y ?? 0 });
      const label = p.labels?.[0];
      if (label) names.set(p.id, { text: label.text ?? '', box: boxOf(label) });
    }
    for (const child of node.children ?? []) {
      boxes.set(child.id, boxOf(child));
      collect(child);
    }
    for (const edge of node.edges ?? []) {
      routes.set(edge.id, sectionPoints(edge));
      if (edge.junctionPoints?.length) splits.set(edge.id, edge.junctionPoints);
    }
  };
  collect(placed);
  for (const list of tapsIn.values()) for (const tap of list) boxes.delete(tap.id);
  const cells = new Map<string, PlacedCells>();
  // An open op's groups are marked on its top edge, as a closed op's are: its lines cross
  // that edge right above their places in the strip.
  for (const [id, { row }] of stripRows) {
    const at = boxes.get(stripNode(id));
    const box = boxes.get(id);
    boxes.delete(stripNode(id));
    if (at && box && places.kind !== 'free') cells.set(id, placedCells(row, at.x, box.y));
  }
  // A change leaves its op as a stub of its own, with the memref's name beside it, and its
  // lines go on from the stub's end.
  const detours: Detour[] = [];
  /** Where each change's lines start, by the edges'. */
  const stubEnd = new Map<number, Point>();
  for (const [port, { node, name }] of changePorts) {
    const list = edges.flatMap((_, i) => (portOf.get(i) === port ? [i] : []));
    const starts = list.map((i) => routes.get(pieces[i]![0] ?? '') ?? []);
    const start = starts.find((points) => points.length > 0)?.[0];
    if (start === undefined) continue;
    const out = changeStub(
      start,
      starts.flatMap((points) => points.slice(1, 2)),
    );
    const named = names.get(port)?.box;
    const label = named
      ? { x: named.x, y: named.y + named.height / 2 }
      : { x: start.x, y: out[1]!.y };
    detours.push({ node, name, out, label, edges: list });
    for (const i of list) stubEnd.set(i, out[1]!);
  }
  const strips = new Map<string, StripName[]>();
  for (const node of model.nodes) {
    const box = argBox(node.id);
    if (box === undefined || !isNamed(node)) continue;
    const at = ports.get(stripBoxOf(node.id) ? stripIn(box, node.id) : argPort(box, node.id));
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
  const routeOf = (i: number): Point[] => {
    const { source } = edges[i]!;
    const points = (pieces[i] ?? []).flatMap((id, k) =>
      (routes.get(id) ?? []).slice(k === 0 ? 0 : 1),
    );
    const first = points[0];
    if (!first) return points;
    // A change's line goes on from the end of its stub out of the op: from its next point,
    // where the stub reaches that.
    const stub = stubEnd.get(i);
    if (stub) {
      if (points[1] && points[1].y - stub.y < 0.5) points.shift();
      else points[0] = stub;
    }
    // From an argument named in a strip node: through the strip, beside the name.
    const strip = stripBoxOf(source);
    if (strip !== undefined) points.unshift({ x: first.x, y: first.y - stripNodeHeight });
    // From the dot where it leaves the line of the name it was made under.
    const dot = splitOf.get(i);
    const own = dot ? startingAt(points, dot) : points;
    if (linked.has(i)) return intoSide(own, lineAt(i));
    // Carried back into a section: to the argument's line, not down along it.
    const tap = meeting.get(i);
    if (tap) return intoSide(own, mergeLine(tap), 0);
    // Round to the top of a loop: up to the line it joins, not along it.
    if (joined.has(i)) return upTo(points, entryRuns(i));
    return own;
  };
  // Into an open op's strip, a line turns above the box, as into a closed op, and comes
  // straight down to its argument. ELK crosses the box where it likes, then turns in the strip.
  const intoStrips = new Map<string, number[]>();
  edges.forEach((e, i) => {
    const box = stripBoxOf(e.target);
    if (box !== undefined) intoStrips.set(box, [...(intoStrips.get(box) ?? []), i]);
  });
  let straight: Map<number, Point[]> | undefined;
  const pointsOf = (i: number): Point[] => {
    straight ??= new Map(
      [...intoStrips].flatMap(([box, list]) =>
        straightInto(
          list.map((k) => [k, routeOf(k)] as const),
          boxes.get(box)!.y,
        ),
      ),
    );
    return straight.get(i) ?? routeOf(i);
  };
  /**
   * The lines from where a next iteration's joins at a loop's top: down to
   * their first bend, and on to the next point.
   */
  const entryRuns = (i: number): Run[] => {
    const top = pieceInto.get(pieces[i]!.slice(-1)[0]!);
    return [...routes].flatMap(([id, [start, bend, after]]) =>
      start && bend && pieceFrom.get(id) === top ? [{ bend, after }] : [],
    );
  };
  /** The line an edge runs into the side of, down to there. */
  const lineAt = (i: number): Point[] => {
    const { tap } = linked.get(i)!;
    for (const [line, taps] of tapsOf)
      if ([...taps.values()].includes(tap)) return tapPoints(line, tap);
    return [];
  };
  /** An argument's line, from its port down to the point where it parts to its uses. */
  const mergeLine = (tap: Tap): Point[] => {
    const into = [...pieceInto].find(([, target]) => target === `${tap.id}:in`);
    return (into && routes.get(into[0])) ?? [];
  };
  /** A line's points down to the one changes run into. */
  const tapPoints = (line: number, tap: Tap): Point[] => {
    const ids = pieces[line]!;
    const end = ids.findIndex((id) => pieceInto.get(id) === `${tap.id}:in`);
    return ids.slice(0, end + 1).flatMap((id) => routes.get(id) ?? []);
  };
  /** Where edges sharing a port part or meet: the split ELK reports nearest it, else the port itself. */
  const splitNear = (start: Point, ids: (string | undefined)[]): Point => {
    const candidates = ids.flatMap((id) => splits.get(id ?? '') ?? []);
    const distance = (p: Point) => Math.abs(p.x - start.x) + Math.abs(p.y - start.y);
    return candidates.reduce<Point>(
      (best, p) => (best === start || distance(p) < distance(best) ? { x: p.x, y: p.y } : best),
      start,
    );
  };
  const dots: Dot[] = [];
  // Where a change to a memref leaves the line of the name it was made under.
  const splitOf = new Map<number, Point>();
  const changes = new Map<string, number[]>();
  edges.forEach((e, i) => {
    if (!regions.has(e.source) && !portOf.has(i)) return;
    if (within(e.target, e.source)) return;
    const start = startOf(i);
    // A change leaves its op by a stub of its own, from which its lines part as any value's.
    if (changePorts.has(start)) return;
    changes.set(start, [...(changes.get(start) ?? []), i]);
  });
  for (const [start, list] of changes) {
    const at = ports.get(start);
    if (!at || list.length < 2 || !list.some((i) => edges[i]!.as !== undefined)) continue;
    const split = splitNear(
      at,
      list.map((i) => pieces[i]?.[0]),
    );
    dots.push({ at: split, modified: true, edges: list });
    for (const i of list) if (edges[i]!.as !== undefined) splitOf.set(i, split);
  }
  const labels: EdgeLabel[] = [];
  // Where the next iteration's lines come round to the top of the loop.
  for (const i of [...joined, ...meeting.keys()]) {
    const at = pointsOf(i).slice(-1)[0];
    if (at) dots.push({ at, modified: false, edges: [i] });
  }
  // Each value's line, which branches to its uses. A change to a memref is a line of its own.
  const trunks: Trunk[] = [];
  const lines = edges.map((_, i) => ({ points: pointsOf(i), branch: 0 }));
  const sharing = new Map<string, Map<number, Point[]>>();
  edges.forEach((e, i) => {
    const start = startOf(i);
    if (start === e.source || splitOf.has(i)) return;
    sharing.set(start, (sharing.get(start) ?? new Map<number, Point[]>()).set(i, lines[i]!.points));
  });
  for (const [start, uses] of sharing) {
    const value = branchesOf(uses);
    trunks.push(...value.trunks);
    for (const [i, line] of value.ends) lines[i] = line;
    /** Whether a change to a memref leaves the others there. */
    const changeParts = (at: Point, of: number[]) =>
      of.some((i) => {
        const { points, branch } = value.ends.get(i)!;
        return edges[i]!.kind === 'memory' && isNear(points[branch]!, at);
      });
    for (const { at, edges: of } of value.splits)
      if (!dots.some((dot) => dot.modified && isNear(dot.at, at)))
        dots.push({ at, modified: changeParts(at, of), edges: of });
    // A change's name goes beside its stub.
    const name = changePorts.has(start) ? undefined : names.get(start);
    if (name) labels.push({ ...name, edges: [...uses.keys()] });
  }
  for (const [id, { row }] of tops) {
    const box = boxes.get(id);
    if (box) cells.set(id, placedCells(row, box.x, box.y));
  }
  // A value in several of an op's groups: its line ends in the first, and forks just above
  // the op to the others.
  const forks: Fork[] = [];
  edges.forEach((e, i) => {
    const ends = tops.get(e.target)?.ends.get(e.value);
    const box = boxes.get(e.target);
    const { points } = lines[i]!;
    const [before, end] = points.slice(-2);
    if (!ends || ends.length < 2 || !box || !before || !end || linked.has(i)) return;
    const rise = Math.min(FORK_RISE, Math.max(0, (end.y - before.y) / 2));
    const at = { x: end.x, y: end.y - rise };
    for (const x of ends.slice(1))
      forks.push({
        edge: i,
        points: [at, { x: box.x + x, y: at.y }, { x: box.x + x, y: end.y }],
      });
    dots.push({ at, modified: e.kind === 'memory', edges: [i] });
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
  const isOut = (e: GraphEdge) => e.kind === 'leave' || (e.kind === 'memory' && isLeaving(e));
  /** Whether a line out of a region goes on from its bottom. */
  const goesOn = (e: GraphEdge) =>
    edges.some(
      (o) => o.source === e.target && nameAtSource(o) === e.value && !within(o.target, e.target),
    );
  /** A line's points, and for one past a region's ops where it has the changes made there: it is leaving from there. */
  const leavingPart = (i: number): Pick<PlacedEdge, 'points' | 'branch' | 'leaves'> => {
    const e = edges[i]!;
    const { points, branch } = lines[i]!;
    const tap = isPassing(e) ? tapsOf.get(i)?.get(leftFrom(e)) : undefined;
    const changes = [...linked].flatMap(([from, to]) =>
      to.tap === tap ? lines[from]!.points.slice(-1) : [],
    );
    const last = changes.reduce<Point | undefined>((a, b) => (a && a.y > b.y ? a : b), undefined);
    if (!last) return { points, branch, leaves: undefined };
    const after = points.findIndex(
      (p, k) => k > 0 && points[k - 1]!.y <= last.y && last.y <= p.y && Math.abs(p.x - last.x) < 4,
    );
    if (after === -1) return { points, branch, leaves: undefined };
    points.splice(after, 0, { x: points[after]!.x, y: last.y });
    return { points, branch: after <= branch ? branch + 1 : branch, leaves: after };
  };
  // The order ELK gave each op's lines, left to right.
  const order = new Map<string, string[]>();
  if (places.kind === 'probe')
    for (const [id, { ends }] of tops) {
      const x = (value: string) => ports.get(cellPort(id, value))?.x ?? 0;
      order.set(
        id,
        [...ends.keys()].sort((a, b) => x(a) - x(b)),
      );
    }
  const layout: Layout = {
    width: placed.width ?? 0,
    height: placed.height ?? 0,
    boxes,
    regions: new Set([...regions].filter((id) => byId.has(id))),
    strips,
    sections,
    trunks,
    bounds,
    joins,
    detours,
    dots,
    labels,
    cells,
    forks,
    edges: edges.map((e, i) => ({
      ...e,
      open: joined.has(i) || meeting.has(i) || (!linked.has(i) && isOut(e) && goesOn(e)),
      ...leavingPart(i),
    })),
  };
  return { layout, order };
}

/**
 * Lines down across a box's `top`, each ending straight below where it last
 * turns: its turns below `top` are made above it instead, on levels of their
 * own between the box and the lines' last runs above it.
 */
function straightInto(
  lines: readonly (readonly [number, Point[]])[],
  top: number,
): [number, Point[]][] {
  const turns = lines.flatMap(([i, points]) => {
    const end = points[points.length - 1];
    let at = points.length - 1;
    while (at >= 0 && points[at]!.y >= top - 0.5) at--;
    const above = points[at];
    if (!end || !above || Math.abs(above.x - end.x) < 0.5) return [];
    return [{ i, points: points.slice(0, at + 1), from: above, end }];
  });
  if (turns.length === 0) return [];
  const floor = Math.max(...turns.map((t) => t.from.y));
  // Of those that turn right, the one that ends furthest right turns highest, and so on left:
  // then two that turn the same way cross only if one's turn holds the other's.
  const rank = (t: { from: Point; end: Point }) =>
    t.end.x > t.from.x ? -t.end.x : Number.MAX_VALUE / 2 + t.end.x;
  turns.sort((a, b) => rank(a) - rank(b));
  return turns.map(({ i, points, from, end }, k) => {
    const y = floor + ((top - floor) * (k + 1)) / (turns.length + 1);
    return [i, [...points, { x: from.x, y }, { x: end.x, y }, end]];
  });
}

/** A row of groups placed with its left end at `x` and its top at `y`. */
function placedCells(row: CellRow, x: number, y: number): PlacedCells {
  return { y, cells: row.cells.map((cell) => ({ ...cell, x: x + cell.x })) };
}

/** A line's points from a dot on it on. */
function startingAt(points: readonly Point[], dot: Point): Point[] {
  const near = (a: number, b: number, c: number) =>
    Math.min(a, b) - 0.5 <= c && c <= Math.max(a, b) + 0.5;
  const at = points.findIndex((p, i) => {
    const next = points[i + 1];
    return next !== undefined && near(p.x, next.x, dot.x) && near(p.y, next.y, dot.y);
  });
  return at === -1 ? [...points] : [dot, ...points.slice(at + 1)];
}

/** A line's points when it goes up into lines that run down from the same place (`runs`): up to where it meets them. */
function upTo(points: Point[], runs: readonly Run[]): Point[] {
  const [corner, end] = points.slice(-2);
  if (!corner || !end) return points;
  const y = Math.max(-Infinity, ...runs.map((run) => run.bend.y));
  const up = corner.y <= y ? points.slice(0, -1) : [...points.slice(0, -1), { x: end.x, y }];
  // Coming in along one's bend: it stops where it meets the bend, not running along it.
  const [before, last] = up.slice(-2);
  if (!before || !last || Math.abs(before.y - last.y) > 0.5) return up;
  for (const { bend, after } of runs) {
    if (!after || Math.abs(bend.y - after.y) > 0.5 || Math.abs(last.y - bend.y) > 0.5) continue;
    const [low, high] = [Math.min(bend.x, after.x), Math.max(bend.x, after.x)];
    if (Math.max(before.x, last.x) <= low || Math.min(before.x, last.x) >= high) continue;
    const x = Math.abs(before.x - low) < Math.abs(before.x - high) ? low : high;
    return [...up.slice(0, -1), { x, y: last.y }];
  }
  return up;
}

/** A line from where it starts: its first bend, and the point after. */
interface Run {
  bend: Point;
  after: Point | undefined;
}

/** A line's points when it runs into the side of another, `line`, beside its end: `gap` short of it. */
function intoSide(points: Point[], line: readonly Point[], gap = LINK_GAP): Point[] {
  const [from, corner, end] = points.slice(-3);
  if (!from || !corner || !end || Math.abs(from.y - corner.y) > 0.5) return points;
  const side = line.findIndex((p, i) => {
    const next = line[i + 1];
    return (
      next !== undefined &&
      Math.abs(p.x - next.x) < 0.5 &&
      p.y <= corner.y &&
      corner.y <= next.y &&
      Math.abs(p.x - corner.x) < 4
    );
  });
  if (side === -1) return points;
  const x = line[side]!.x + (from.x < corner.x ? -gap : gap);
  return [...points.slice(0, -2), { x, y: corner.y }];
}

function sectionPoints(edge: ElkExtendedEdge): Point[] {
  const section = edge.sections?.[0];
  if (!section) return [];
  return [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({
    x,
    y,
  }));
}
