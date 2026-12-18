import { stripLocations } from '../dump/locations';
import { type BadgeWay, canOpenRegion, isExpanded } from '../nav/actions';
import {
  carriedFrom,
  consumerPoints,
  loopLevels,
  type Node,
  nodeKey,
  memoryExit,
  nodeLine,
  nodeOfValue,
  nodeOpName,
  modifiedInPlace,
  producerPoints,
  regionEnds,
  sourcesOf,
  usedValues,
} from '../nav/dataflow';
import { shownHidden } from '../nav/hiddenNodes';
import { type NavState, traceOf, visibleNodes } from '../nav/navState';
import { nodeTint, type Tint } from '../nav/nodeTint';
import { enclosingOps, type SubRegionWay, subRegionWays } from '../nav/regions';
import { valueType } from '../nav/valueType';
import { isInside } from '../ssa/buffers';
import { boundValue } from '../ssa/carried';
import type { SsaGraph, Value } from '../ssa/graph';
import { hasNextIteration } from '../ssa/memory';
import { regionExit, whileLoop } from '../ssa/regionExit';
import { argumentGroup, type OperandGroups, operandGroups } from './operandGroups';
import { BUILT_IN_QUOTED_NAME_OPS, type QuotedNameOps, quotedName } from './quotedName';
import { OP_NAME_LIMIT, shortOpName } from './shortOpName';
import type { Op, Region } from '../ssa/structure';

/** A value a node defines, with its type as printed (for the tooltip). */
export interface TypedName {
  name: string;
  type: string | undefined;
}

/** One visible op or block argument. Plain data: it is posted to the webview as is. */
export interface GraphNode {
  id: string;
  kind: 'op' | 'argument';
  /** Short: result names and op name (a long one cut in the middle), or the argument's name. Types go in `types`. */
  label: string;
  /** The ways it can be expanded at all: the focus offers several levels of each. */
  ways: BadgeWay[];
  /** The ways that are expanded: collapsing them would change the view. */
  expanded: BadgeWay[];
  /** A region op that can be opened (`closed`) or closed again (`open`). */
  region: 'closed' | 'open' | undefined;
  /** What can be done to all the regions in it at once; none without region ops in it. */
  subRegions: SubRegionWay[];
  focus: boolean;
  /** How the navigation view colours it: its role to the focus, and its level. */
  tint: Tint;
  /** A loop node's level each way; its tint has only the nearer. */
  loopLevels: { producer: number; consumer: number } | undefined;
  traced: boolean;
  pinned: boolean;
  /** Hidden, and shown faded while the view shows its hidden nodes: nothing can be done to it but Unhide. */
  hidden: boolean;
  /** One of the several ops the focus was followed to from another pass. */
  grouped: boolean;
  /** The user's tags, in their order; none on most nodes. */
  tags: string[];
  /** The op's header as written (locations dropped, long ones cut), or what declares the argument. */
  summary: string;
  types: TypedName[];
  /** First source line, relative to the dump. */
  line: number;
  /** The nearest enclosing region op that is also visible. */
  parent: string | undefined;
  /** The innermost box it is drawn in: the parent's, or a nearer one of the model's `boxes`. */
  box: string | undefined;
  /** Which of that box's regions it is in, when its op has several. */
  section: number | undefined;
  /**
   * A region op with several regions: a name for each (`before`, `do`;
   * `then`, `else`; `case 2`), empty where the text gives none.
   */
  sections: string[] | undefined;
  /**
   * The memrefs it modifies without returning them, by name: their lines go
   * on below it. Only those with a line in and a line on from here.
   */
  modifies: string[];
  /**
   * An op written with `ins(…)` or `outs(…)`: the values of its operands in
   * each group. Its lines end in a cell for each group.
   */
  operandGroups: OperandGroups | undefined;
  /** An argument standing for an operand in an `ins(…)` or `outs(…)` group: which. */
  argumentGroup: 'ins' | 'outs' | undefined;
}

/**
 * A region op the view doesn't show, drawn as a box because an argument of its
 * region is shown: it says whose argument that is, and which of the shown ops
 * are in there with it. It is no node: nothing can be done to it.
 */
export type ContextBox = Pick<
  GraphNode,
  'id' | 'label' | 'summary' | 'types' | 'box' | 'section' | 'sections' | 'operandGroups'
>;

/**
 * `use`: an operand. `binding`: a region argument standing for an operand
 * (`ins`/`outs`, a dispatch's operands, the start values of `iter_args`).
 * `carry`: the value a loop carries into its argument (by `scf.yield` for the
 * next iteration, by `scf.condition` into an `scf.while`'s `do` region; drawn
 * from that terminator when it is shown). `capture`: a value
 * used inside an op's region but defined outside it. `exit`: a terminator
 * handing a value out of its region to the owner's result. `leave`: a memref
 * modified in a region going out of it, to be used after: from the op that
 * modified it, or past the region's ops from before it. `memory`: a change to a
 * memref that the line of the name used doesn't show: made under another name
 * (`as`), or by an op the memref has no line into. `next`: what a loop's
 * iteration leaves in a memref for an op in the next one.
 */
export type EdgeKind =
  'use' | 'binding' | 'carry' | 'capture' | 'exit' | 'leave' | 'memory' | 'next';

/** What an operand of an `scf.for` sets about the loop. */
export type BoundRole = 'start' | 'step' | 'end';

/** An `scf.for`'s operand that controls the loop, while the loop's variable is shown. */
export interface LoopBound {
  role: BoundRole;
  /** The loop's variable: the three bounds' lines join into it. */
  variable: string;
}

/** Data flows from `source` to `target`. */
export interface GraphEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  /** The value that flows. */
  value: string;
  /**
   * For an edge from a terminator: the operand it passes on. A value passed
   * two ways (out to the result, and back round the loop) is drawn once out
   * of the terminator, then split.
   */
  operand: string | undefined;
  /**
   * For an `scf.for`'s start, step or end, with the loop's variable shown: which one. The edge still goes to
   * the loop, whose operand it is; a value that is two of them has an edge for each.
   */
  bound: LoopBound | undefined;
  /** For a memref last modified under another name than the one used (`value`): that name. */
  as: string | undefined;
  /** For a memref going past a region's ops out of it: which of the target's regions. */
  section: number | undefined;
  /** For `next`: the loop it goes round to the top of, when that is drawn as a box. */
  loop: string | undefined;
}

export interface GraphModel {
  nodes: GraphNode[];
  /** Boxes around some of the nodes, of ops that are not among them; outer ones first. */
  boxes: ContextBox[];
  edges: GraphEdge[];
  /** Whether the view shows its hidden nodes, and how many it would show. */
  hidden: { shown: boolean; count: number };
}

/**
 * The nodes a navigation view shows, in source order, and the data flow
 * between them; with `showHidden`, the hidden nodes next to them too. `quotedOps`
 * are labelled by the name they wrap.
 */
export function graphModel(
  graph: SsaGraph,
  state: NavState,
  quotedOps: QuotedNameOps = BUILT_IN_QUOTED_NAME_OPS,
  showHidden = false,
): GraphModel {
  const hidden = shownHidden(graph, state);
  const shown = visibleNodes(graph, state);
  const visible = showHidden && hidden.size > 0 ? new Map([...shown, ...hidden]) : shown;
  const traced = traceOf(graph, state)?.nodes;
  const focusKey = state.focus && nodeKey(state.focus.node);
  const ordered = inOrder(visible);
  // All of it is shown, and nothing is about a focus.
  const nothingToExpand = !state.focus && state.whole;

  const keyOf = (op: Op): string => nodeKey({ kind: 'op', op });
  const subRegions = subRegionWays(
    graph,
    (op) => state.opened.has(keyOf(op)),
    (op) => shown.has(keyOf(op)),
  );

  const around = contextOps(visible);
  const boxed = new Map([...visible, ...around]);
  const placed = (node: Node): Pick<GraphNode, 'box' | 'section'> => {
    const box = enclosingVisible(boxed, node);
    return { box, section: box === undefined ? undefined : sectionIn(boxed.get(box)!, node) };
  };
  const { edges, modifies } = flowOf(graph, visible, ordered, around);

  const nodes = ordered.map((node): GraphNode => {
    const id = nodeKey(node);
    const isHidden = !shown.has(id);
    const ways: BadgeWay[] =
      nothingToExpand || isHidden
        ? []
        : [
            ...(producerPoints(graph, node).length > 0 ? (['producers'] as const) : []),
            ...(consumerPoints(graph, node).length > 0 ? (['consumers'] as const) : []),
          ];
    return {
      id,
      kind: node.kind,
      label: label(graph, node, quotedOps),
      ways,
      expanded: ways.filter((way) => isExpanded(state, node, way)),
      region: isHidden
        ? undefined
        : state.opened.has(id)
          ? 'open'
          : canOpenRegion(graph, state, node)
            ? 'closed'
            : undefined,
      subRegions: node.kind === 'op' && !isHidden ? [...(subRegions.get(node.op) ?? [])] : [],
      focus: id === focusKey,
      tint: nodeTint(graph, state, node),
      loopLevels: state.focus && loopLevels(graph, state.focus.node, node),
      traced: traced?.has(id) ?? false,
      pinned: state.pinned.has(id),
      hidden: isHidden,
      grouped: state.group.has(id),
      tags: [...(state.tags.get(id)?.tags ?? [])],
      summary: summary(graph, node),
      types: definedTyped(graph, node),
      line: nodeLine(node),
      parent: enclosingVisible(visible, node),
      ...placed(node),
      sections: node.kind === 'op' ? regionNames(graph, node.op) : undefined,
      modifies: modifies.get(id) ?? [],
      operandGroups: node.kind === 'op' ? operandGroups(graph, node.op) : undefined,
      argumentGroup: node.kind === 'argument' ? argumentGroup(graph, node.value) : undefined,
    };
  });

  const boxes = inOrder(around).map((node): ContextBox => ({
    id: nodeKey(node),
    label: label(graph, node, quotedOps),
    summary: summary(graph, node),
    types: definedTyped(graph, node),
    ...placed(node),
    sections: regionNames(graph, node.op),
    operandGroups: operandGroups(graph, node.op),
  }));
  return { nodes, boxes, edges, hidden: { shown: showHidden, count: hidden.size } };
}

type OpNode = Extract<Node, { kind: 'op' }>;

/** The ops of the regions whose arguments are shown, that are not shown themselves. */
function contextOps(visible: ReadonlyMap<string, Node>): Map<string, OpNode> {
  const ops = new Map<string, OpNode>();
  for (const node of visible.values()) {
    const op = node.kind === 'argument' ? node.value.region.owner : undefined;
    const owner: OpNode | undefined = op && { kind: 'op', op };
    if (owner && !visible.has(nodeKey(owner))) ops.set(nodeKey(owner), owner);
  }
  return ops;
}

/** The data flow between the nodes a view shows, as its graph draws it. */
export function dataFlowEdges(graph: SsaGraph, visible: ReadonlyMap<string, Node>): GraphEdge[] {
  return flowOf(graph, visible, inOrder(visible)).edges;
}

/**
 * The edges, and the memrefs each op modifies that have a line in and a line on from it.
 * `around` are the ops drawn as boxes though they are not shown.
 */
function flowOf(
  graph: SsaGraph,
  visible: ReadonlyMap<string, Node>,
  ordered: readonly Node[],
  around: ReadonlyMap<string, Node> = new Map(),
): { edges: GraphEdge[]; modifies: Map<string, string[]> } {
  const edges = edgesOf(graph, visible, ordered, around);
  const modifies = new Map<string, string[]>();
  if (!graph.memory) return { edges, modifies };
  // A region op drawn around its ops: the ones in it show what it modifies.
  const boxes = new Set(ordered.map((node) => enclosingVisible(visible, node)));
  const into = new Set(
    edges.flatMap((e) => (NOT_INTO.includes(e.kind) ? [] : [`${e.target} ${e.value}`])),
  );
  const on = new Set(edges.map((e) => `${e.source} ${e.as ?? e.value}`));
  const inPlace = new Map<string, Set<string>>();
  for (const node of ordered) {
    const id = nodeKey(node);
    if (node.kind !== 'op' || boxes.has(id)) continue;
    const names = new Set([...modifiedInPlace(graph, node.op)].map((value) => value.name));
    if (names.size === 0) continue;
    inPlace.set(id, names);
    const drawn = [...names].filter((name) => into.has(`${id} ${name}`) && on.has(`${id} ${name}`));
    if (drawn.length > 0) modifies.set(id, drawn);
  }
  for (const edge of edges) {
    // Without a line in, there is none to go on: the change is all there is to draw.
    if (!['use', 'binding', 'carry', 'capture'].includes(edge.kind)) continue;
    if (inPlace.get(edge.source)?.has(edge.value) && !into.has(`${edge.source} ${edge.value}`))
      edge.kind = 'memory';
  }
  return { edges, modifies };
}

/** Edges that don't bring a value to the op they lead to. */
const NOT_INTO: readonly EdgeKind[] = ['exit', 'leave', 'next'];

function edgesOf(
  graph: SsaGraph,
  visible: ReadonlyMap<string, Node>,
  ordered: readonly Node[],
  around: ReadonlyMap<string, Node>,
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const link = (
    source: string,
    target: string,
    kind: EdgeKind,
    value: Value,
    {
      operand,
      as,
      section,
      loop,
    }: { operand?: Value; as?: Value; section?: number; loop?: string } = {},
  ): void => {
    // One edge per value and user: `%a` used twice by one op is one arrow.
    const way = kind === 'leave' ? `:${kind}:${section ?? ''}` : '';
    const key = `${source}>${target}:${value.id}${way}`;
    if (!visible.has(source) || !visible.has(target) || seen.has(key)) return;
    seen.add(key);
    edges.push({
      source,
      target,
      kind,
      value: value.name,
      operand: operand?.name,
      bound: undefined,
      as: as === value ? undefined : as?.name,
      section,
      loop,
    });
  };
  /** The innermost loop drawn around both ops: what one of them leaves for the other goes round it. */
  const loopAround = (from: Node, user: Op): string | undefined =>
    enclosingOps(from)
      .filter((op) => hasNextIteration(op) && isInside(user.block.region, op))
      .map((op) => nodeKey({ kind: 'op', op }))
      .find((key) => visible.has(key) || around.has(key));
  /** From where `user` gets a value: for a memref, the op that last modified it. */
  const add = (value: Value, user: Op, target: string, kind: EdgeKind): void => {
    for (const { node, way, as } of sourcesOf(graph, user, value))
      if (way === 'line') link(nodeKey(node), target, kind, value);
      else if (way === 'next')
        link(nodeKey(node), target, way, value, { as, loop: loopAround(node, user) });
      else link(nodeKey(node), target, 'memory', value, { as });
  };
  /** The memrefs the ops in an op's regions modify, out of them; and those a `linalg` body's yield writes. */
  const leaveRegions = (op: Op, id: string): void => {
    for (const { name, region, sources } of regionEnds(graph, op)) {
      const [inside, before] = partition(
        sources,
        (s) => s.op !== undefined && isInside(s.op.block.region, op),
      );
      let linked = false;
      for (const { op: from, way, as } of inside) {
        const source = nodeKey({ kind: 'op', op: from! });
        link(source, id, way === 'link' ? 'memory' : 'leave', name, { as });
        linked ||= way === 'link' && visible.has(source);
      }
      // What a view changed in the region joins the line of the memref, which goes on past it.
      if (linked)
        for (const s of before)
          link(nodeKey(s.op ? { kind: 'op', op: s.op } : nodeOfValue(name)), id, 'leave', name, {
            section: region,
          });
    }
    const written = memoryExit(graph, op);
    const ended = written && regionEnds(graph, written.owner).map((end) => end.name);
    written?.names.forEach((name, i) => {
      if (ended?.includes(name)) return;
      const operand = graph.info[op.id]!.operands[i];
      link(id, nodeKey({ kind: 'op', op: written.owner }), 'leave', name, { operand });
    });
  };
  for (const node of ordered) {
    const id = nodeKey(node);
    if (node.kind === 'argument') {
      const bound = boundValue(graph, node.value);
      const binding = node.value.def.kind === 'argument' ? node.value.def.binding : undefined;
      if (bound && binding) add(bound, binding.op, id, 'binding');
      const carried = carriedFrom(graph, node.value);
      if (carried) {
        // Drawn from the terminator passing it, when shown: the yield carrying it back
        // round the loop, the condition passing it on into a while loop's body.
        const from = nodeKey({ kind: 'op', op: carried.terminator });
        if (visible.has(from)) link(from, id, 'carry', carried.value, { operand: carried.value });
        else add(carried.value, carried.terminator, id, 'carry');
      }
      continue;
    }
    const info = graph.info[node.op.id]!;
    const bounds = loopBounds(graph, node.op);
    const variable = bounds && nodeKey(nodeOfValue(bounds.variable));
    if (bounds && variable !== undefined && visible.has(variable))
      for (const { role, value } of bounds.operands) {
        const source = nodeKey(nodeOfValue(value));
        if (!visible.has(source)) continue;
        edges.push({
          source,
          target: id,
          kind: 'use',
          value: value.name,
          operand: undefined,
          bound: { role, variable },
          as: undefined,
          section: undefined,
          loop: undefined,
        });
        // It has its arrow: none as a plain operand or capture.
        seen.add(`${source}>${id}:${value.id}`);
      }
    const operands = new Set(info.operands);
    for (const value of usedValues(graph, node.op))
      add(value, node.op, id, operands.has(value) ? 'use' : 'capture');
    leaveRegions(node.op, id);
    const exit = regionExit(graph, node.op);
    // Named after the result it becomes, one arrow per result.
    exit?.results.forEach((result, i) =>
      link(id, nodeKey(nodeOfValue(result)), 'exit', result, { operand: exit.operands?.[i] }),
    );
  }
  return edges;
}

function partition<T>(list: readonly T[], test: (item: T) => boolean): [T[], T[]] {
  return [list.filter(test), list.filter((item) => !test(item))];
}

/** The order of an `scf.for`'s first operands: `%lb to %ub step %step`. */
const BOUND_ROLES: readonly BoundRole[] = ['start', 'end', 'step'];

/** An `scf.for`'s start, end and step, and the variable they control; undefined for any other op. */
function loopBounds(
  graph: SsaGraph,
  op: Op,
): { variable: Value; operands: { role: BoundRole; value: Value }[] } | undefined {
  const entry = op.name === 'scf.for' ? op.regions[0]?.blocks[0] : undefined;
  const variable = entry && graph.blockArguments.get(entry)?.[0];
  if (!variable) return undefined;
  const { operands } = graph.info[op.id]!;
  return {
    variable,
    operands: BOUND_ROLES.flatMap((role, i) => {
      const value = operands[i];
      return value ? [{ role, value }] : [];
    }),
  };
}

/** Source order. */
function inOrder<T extends Node>(visible: ReadonlyMap<string, T>): T[] {
  return [...visible.values()].sort((a, b) => nodeLine(a) - nodeLine(b) || order(a, b));
}

/** Ops before arguments on a shared line, then by id: a stable order. */
function order(a: Node, b: Node): number {
  if (a.kind !== b.kind) return a.kind === 'op' ? -1 : 1;
  const id = (n: Node): number => (n.kind === 'op' ? n.op.id : n.value.id);
  return id(a) - id(b);
}

/**
 * `%0 = arith.addf`, `%5:2 = scf.for`, `func.return`, `%1 = "onnx.Relu"` for
 * an op wrapping another by name; an argument's own name.
 */
function label(graph: SsaGraph, node: Node, quotedOps: QuotedNameOps): string {
  if (node.kind === 'argument') return node.value.name;
  const results = graph.info[node.op.id]!.header.results;
  const names = results.map((r) => (r.count > 1 ? `${r.name}:${r.count}` : r.name)).join(', ');
  const quoted = quotedName(graph.structure.scanned, node.op, quotedOps);
  // The quotes count towards the limit, so a quoted name is as wide as any other.
  const name =
    quoted === undefined
      ? shortOpName(node.op.name)
      : `"${shortOpName(quoted, OP_NAME_LIMIT - 2)}"`;
  return names ? `${names} = ${name}` : name;
}

/** Long attribute dictionaries make headers of thousands of characters: a tooltip shows the start. */
const SUMMARY_LIMIT = 600;

function summary(graph: SsaGraph, node: Node): string {
  const text =
    node.kind === 'op'
      ? graph.structure.scanned.lines
          .slice(node.op.startLine, node.op.headerEndLine + 1)
          .map(stripLocations)
          .join(' ')
          .replace(/\s+/g, ' ')
          .replace(/\s*\{$/, '')
          .trim()
      : `${node.value.name}: argument of ${nodeOpName(node)}`;
  return text.length > SUMMARY_LIMIT ? `${text.slice(0, SUMMARY_LIMIT - 1)}…` : text;
}

function definedTyped(graph: SsaGraph, node: Node): TypedName[] {
  const values = node.kind === 'op' ? graph.info[node.op.id]!.results : [node.value];
  return values.map((value) => ({ name: value.name, type: valueType(graph, value) }));
}

function enclosingVisible(visible: ReadonlyMap<string, Node>, node: Node): string | undefined {
  let owner: Op | undefined =
    node.kind === 'op' ? node.op.block.region.owner : node.value.region.owner;
  for (; owner; owner = owner.block.region.owner) {
    const key = nodeKey({ kind: 'op', op: owner });
    if (visible.has(key)) return key;
  }
  return undefined;
}

/** The region a node sits in directly: an op's block's, or an argument's. */
function regionOf(node: Node): Region {
  return node.kind === 'op' ? node.op.block.region : node.value.region;
}

/** Which of its parent's regions a node is in, when the parent has several. */
function sectionIn(parent: Node, node: Node): number | undefined {
  if (parent.kind !== 'op' || parent.op.regions.length < 2) return undefined;
  for (let region: Region | undefined = regionOf(node); region;) {
    if (region.owner === parent.op) return region.index;
    region = region.owner?.block.region;
  }
  return undefined;
}

/**
 * A name for each region of an op with several: the keyword opening it
 * (`} do {`, `} else {`, `} case 2 {`), and for the first, which no keyword
 * opens, `before` in a while loop and `then` before an `else`.
 */
function regionNames(graph: SsaGraph, op: Op): string[] | undefined {
  if (op.regions.length < 2) return undefined;
  const { lines } = graph.structure.scanned;
  const names = op.regions.map((region) => {
    if (!region.opener) return '';
    const text = stripLocations(lines.slice(region.opener.start, region.opener.end + 1).join(' '));
    return /^\s*\}\s*([\w.]+(?:\s+-?\d+)?)/.exec(text)?.[1] ?? '';
  });
  if (names[0] === '')
    names[0] = whileLoop(graph, op) ? 'before' : names[1] === 'else' ? 'then' : '';
  return names;
}
