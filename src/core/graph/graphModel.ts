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
import { label } from './nodeLabel';
import { boxAround, type GroupPlan, planGroups, type ShownGroup } from './groupShape';
import { BUILT_IN_QUOTED_NAME_OPS, type QuotedNameOps } from './quotedName';
import type { Op, Region } from '../ssa/structure';

/** A value a node defines, with its type as printed (for the tooltip). */
export interface TypedName {
  name: string;
  type: string | undefined;
}

/** What a user's group of ops is, on the node a closed group is and the box an open one is. */
export interface GroupInfo {
  /** Its key in `NavState.groups`: what a chevron or menu acts on. Also the node's or box's id. */
  key: string;
  /** The name shown: the user's, else the label of its last op. */
  name: string;
  /** How many ops the user put in it (the ops in their regions are not counted). */
  count: number;
  /** The labels of those ops, in source order, for a tooltip. */
  ops: string[];
  open: boolean;
}

/**
 * One visible op or block argument, or a closed group standing for several
 * of them. Plain data: it is posted to the webview as is.
 */
export interface GraphNode {
  id: string;
  kind: 'op' | 'argument' | 'group';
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
  /** One of the several ops the focus was followed to from another pass. */
  grouped: boolean;
  /** For a closed group (`kind` is `group`): what it is; its flags below are its ops' together. */
  group: GroupInfo | undefined;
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
 * A box that is no node: nothing but a frame around nodes. Either a region op
 * the view doesn't show, drawn because an argument of its region is shown: it
 * says whose argument that is, and which of the shown ops are in there with
 * it; or an open group (`group` is set), named for the group.
 */
export type ContextBox = Pick<
  GraphNode,
  'id' | 'label' | 'summary' | 'types' | 'box' | 'section' | 'sections' | 'operandGroups' | 'group'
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
  /** Boxes around some of the nodes, of ops that are not among them and of open groups; outer ones first. */
  boxes: ContextBox[];
  edges: GraphEdge[];
}

/**
 * The nodes a navigation view shows, in source order, and the data flow
 * between them. `quotedOps` are labelled by the name they wrap.
 */
export function graphModel(
  graph: SsaGraph,
  state: NavState,
  quotedOps: QuotedNameOps = BUILT_IN_QUOTED_NAME_OPS,
): GraphModel {
  const visible = visibleNodes(graph, state);
  const traced = traceOf(graph, state)?.nodes;
  const focusKey = state.focus && nodeKey(state.focus.node);
  const ordered = inOrder(visible);
  // All of it is shown, and nothing is about a focus.
  const nothingToExpand = !state.focus && state.whole;

  const keyOf = (op: Op): string => nodeKey({ kind: 'op', op });
  const subRegions = subRegionWays(
    graph,
    (op) => state.opened.has(keyOf(op)),
    (op) => visible.has(keyOf(op)),
  );

  const plan = planGroups(graph, state, visible);
  const around = contextOps(visible, (op) => plan.closed.some((g) => g.covered.has(op.id)));
  const boxed = new Map([...visible, ...around]);
  /** Where a node is drawn: in a region op's box or an open group's, the innermost. */
  const placed = (node: Node, floor = 0): Pick<GraphNode, 'box' | 'section'> => {
    const box = boxAround(boxed, plan.open, node, floor);
    const holder = box === undefined ? undefined : boxed.get(box);
    return { box, section: holder && sectionIn(holder, node) };
  };
  const flow = flowOf(graph, visible, ordered, around);
  const edges = throughGroups(flow.edges, plan);
  const { modifies } = flow;

  const built = ordered.map((node): GraphNode => {
    const id = nodeKey(node);
    const ways: BadgeWay[] = nothingToExpand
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
      region: state.opened.has(id)
        ? 'open'
        : canOpenRegion(graph, state, node)
          ? 'closed'
          : undefined,
      subRegions: node.kind === 'op' ? [...(subRegions.get(node.op) ?? [])] : [],
      focus: id === focusKey,
      tint: nodeTint(graph, state, node),
      loopLevels: state.focus && loopLevels(graph, state.focus.node, node),
      traced: traced?.has(id) ?? false,
      pinned: state.pinned.has(id),
      grouped: state.group.has(id),
      group: undefined,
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

  const byId = new Map(built.map((n) => [n.id, n]));
  const nodes = [
    ...built.filter((n) => !plan.absorbed.has(n.id)),
    ...plan.closed.map((g): GraphNode => {
      const info = groupInfo(graph, g, quotedOps);
      const members = g.members.flatMap((m) => byId.get(nodeKey(m)) ?? []);
      const first: Node = { kind: 'op', op: g.group.ops[0]! };
      const lead = leadMember(members);
      return {
        id: g.key,
        kind: 'group',
        label: info.name,
        ways: [],
        expanded: [],
        region: undefined,
        subRegions: [],
        focus: members.some((m) => m.focus),
        tint: lead.tint,
        loopLevels: lead.loopLevels,
        traced: members.some((m) => m.traced),
        pinned: members.every((m) => m.pinned),
        grouped: members.some((m) => m.grouped),
        group: info,
        tags: [],
        summary: info.ops.join('\n'),
        types: members.flatMap((m) => (m.kind === 'op' ? m.types : [])),
        line: Math.min(...members.map((m) => m.line)),
        parent: enclosingVisible(visible, first),
        ...placed(first, g.covered.size),
        sections: undefined,
        modifies: [],
        operandGroups: undefined,
        argumentGroup: undefined,
      };
    }),
  ].sort((a, b) => a.line - b.line);

  const contextBoxes = inOrder(around).map((node): [ContextBox, number] => [
    {
      id: nodeKey(node),
      label: label(graph, node, quotedOps),
      summary: summary(graph, node),
      types: definedTyped(graph, node),
      ...placed(node),
      sections: regionNames(graph, node.op),
      operandGroups: operandGroups(graph, node.op),
      group: undefined,
    },
    nodeLine(node),
  ]);
  const groupBoxes = plan.open.map((g): [ContextBox, number] => {
    const info = groupInfo(graph, g, quotedOps);
    const first: Node = { kind: 'op', op: g.group.ops[0]! };
    return [
      {
        id: g.key,
        label: info.name,
        summary: info.ops.join('\n'),
        types: [],
        ...placed(first, g.covered.size),
        sections: undefined,
        operandGroups: undefined,
        group: info,
      },
      nodeLine(first),
    ];
  });
  // Outer boxes first: by line, a group before a region op starting on its line, a bigger group before a smaller.
  const size = new Map(plan.open.map((g) => [g.key, g.covered.size]));
  const boxes = [...groupBoxes, ...contextBoxes]
    .sort(
      ([a, aLine], [b, bLine]) =>
        aLine - bLine ||
        Number(b.group !== undefined) - Number(a.group !== undefined) ||
        (size.get(b.id) ?? 0) - (size.get(a.id) ?? 0),
    )
    .map(([box]) => box);
  return { nodes, boxes, edges };
}

/** What a group is, as its node or box tells it. */
function groupInfo(graph: SsaGraph, g: ShownGroup, quotedOps: QuotedNameOps): GroupInfo {
  const ops = g.group.ops.map((op) => label(graph, { kind: 'op', op }, quotedOps));
  return {
    key: g.key,
    name: g.group.name ?? ops[ops.length - 1] ?? '',
    count: ops.length,
    ops,
    open: g.group.open,
  };
}

/**
 * The member a closed group is coloured as: the focus if it is in the group,
 * else the one nearest it, else the first.
 */
function leadMember(members: readonly GraphNode[]): GraphNode {
  const level = (n: GraphNode): number => n.tint.level ?? Infinity;
  return (
    members.find((m) => m.focus) ??
    members.filter((m) => m.tint.role !== 'plain').sort((a, b) => level(a) - level(b))[0] ??
    members[0]!
  );
}

/**
 * The edges with every end in a closed group moved to the group, one line per
 * value; those between two ops of the group are dropped. What the group's
 * ops had of a loop's variable or section no longer applies.
 */
function throughGroups(edges: GraphEdge[], plan: GroupPlan): GraphEdge[] {
  const { absorbed } = plan;
  if (absorbed.size === 0) return edges;
  const seen = new Set<string>();
  const moved: GraphEdge[] = [];
  for (const edge of edges) {
    const source = absorbed.get(edge.source) ?? edge.source;
    const target = absorbed.get(edge.target) ?? edge.target;
    if (source === edge.source && target === edge.target) {
      moved.push(edge);
      continue;
    }
    if (source === target) continue;
    const intoGroup = target !== edge.target;
    const next: GraphEdge = {
      ...edge,
      source,
      target,
      bound: intoGroup ? undefined : edge.bound,
      section: intoGroup ? undefined : edge.section,
      loop: edge.loop !== undefined && absorbed.has(edge.loop) ? undefined : edge.loop,
    };
    const key = [source, target, next.kind, next.value, next.as, next.section, next.operand].join(
      '|',
    );
    if (seen.has(key)) continue;
    seen.add(key);
    moved.push(next);
  }
  return moved;
}

type OpNode = Extract<Node, { kind: 'op' }>;

/** The ops of the regions whose arguments are shown, that are not shown themselves nor swallowed by a closed group. */
function contextOps(
  visible: ReadonlyMap<string, Node>,
  swallowed: (op: Op) => boolean,
): Map<string, OpNode> {
  const ops = new Map<string, OpNode>();
  for (const node of visible.values()) {
    const op = node.kind === 'argument' ? node.value.region.owner : undefined;
    const owner: OpNode | undefined = op && { kind: 'op', op };
    if (owner && !visible.has(nodeKey(owner)) && !swallowed(owner.op))
      ops.set(nodeKey(owner), owner);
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
