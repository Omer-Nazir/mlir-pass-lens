import { boundValue, carriedOperand } from '../ssa/carried';
import { producersOf, type SsaGraph, type Value } from '../ssa/graph';
import {
  type MemoryExit,
  memoryFlow,
  type MemoryLink,
  type RegionEnd,
  type SourceWay,
} from '../ssa/memory';
import { regionExit } from '../ssa/regionExit';
import type { Op } from '../ssa/structure';

/**
 * A node of the navigation graph: an op, or a block argument (which has no
 * producer op and is shown where it is declared).
 */
export type Node = { kind: 'op'; op: Op } | { kind: 'argument'; value: Value };

export function nodeKey(node: Node): string {
  return node.kind === 'op' ? opNodeKey(node.op) : `arg:${node.value.id}`;
}

export function opNodeKey(op: Op): string {
  return `op:${op.id}`;
}

/** The node that defines a value: its op, or the argument itself. */
export function nodeOfValue(value: Value): Node {
  return value.def.kind === 'result'
    ? { kind: 'op', op: value.def.op }
    : { kind: 'argument', value };
}

/**
 * An expansion point. Producer points are an op (all its
 * operands and captures), one operand slot, or a bound block argument (walk
 * through to its operand, and for a loop's argument also to the value the
 * loop carries into it). Consumer points are values (results, or a block
 * argument; also on to the loop arguments they are carried into), an op
 * whose values leave its region (on to the region's owner), or an op that
 * modifies memrefs others use after it. A link is one edge, either way: it keeps a
 * node shown next to another when the focus moves (`connect`).
 */
export type Point =
  | { kind: 'producers'; op: Op }
  | { kind: 'operand'; op: Op; slot: number }
  | { kind: 'argumentProducer'; value: Value }
  | { kind: 'consumers'; value: Value }
  | { kind: 'exit'; op: Op }
  | { kind: 'memory'; op: Op }
  | { kind: 'link'; from: Node; to: Node; way: 'producers' | 'consumers' };

/** Whether a point leads to consumers rather than producers. */
export function isConsumerPoint(point: Point): boolean {
  if (point.kind === 'link') return point.way === 'consumers';
  return point.kind === 'consumers' || point.kind === 'exit' || point.kind === 'memory';
}

/** Where a value comes from as an op uses it. */
export interface ValueSource {
  node: Node;
  way: SourceWay;
  /** The op modified the value in place: it isn't where the name is defined. */
  modified: boolean;
  /** For a memref modified under another name, that name; else the value itself. */
  as: Value;
}

/**
 * Where a value an op uses (or takes into its regions) comes from: where it is
 * defined, or for a memref the ops that last modified it, unless the graph
 * leaves memory out.
 */
export function sourcesOf(graph: SsaGraph, op: Op, value: Value): ValueSource[] {
  const found = graph.memory ? memoryFlow(graph).uses.get(op)?.get(value) : undefined;
  if (!found) return [{ node: nodeOfValue(value), way: 'line', modified: false, as: value }];
  return found.map((source) => ({
    node: source.op ? { kind: 'op', op: source.op } : nodeOfValue(value),
    way: source.way,
    modified: source.op !== undefined,
    as: source.as,
  }));
}

/** The values an op uses or takes into its regions, with memrefs that only ops deeper in it use. */
export function usedValues(graph: SsaGraph, op: Op): Value[] {
  const values = new Set(producersOf(graph, op).map((p) => p.value));
  if (graph.memory) for (const v of memoryFlow(graph).uses.get(op)?.keys() ?? []) values.add(v);
  return [...values];
}

/** The ops that last modified the memrefs this op uses, unless the graph leaves memory out. */
export function memoryWriters(graph: SsaGraph, op: Op): MemoryLink[] {
  return usedValues(graph, op).flatMap((value) =>
    sourcesOf(graph, op, value).flatMap(({ node, modified }) =>
      modified && node.kind === 'op' ? [{ op: node.op, value }] : [],
    ),
  );
}

/** The ops that use a memref this op modified next, unless the graph leaves memory out. */
export function memoryReaders(graph: SsaGraph, op: Op): MemoryLink[] {
  return graph.memory ? (memoryFlow(graph).readers.get(op) ?? []) : [];
}

/** Where an op's changes to memory leave its region, unless the graph leaves memory out. */
export function memoryExit(graph: SsaGraph, op: Op): MemoryExit | undefined {
  return graph.memory ? memoryFlow(graph).exits.get(op) : undefined;
}

/** How the memrefs an op modifies in its regions leave them, unless the graph leaves memory out. */
export function regionEnds(graph: SsaGraph, op: Op): RegionEnd[] {
  return graph.memory ? (memoryFlow(graph).ends.get(op) ?? []) : [];
}

/** The memrefs an op modifies without returning them, unless the graph leaves memory out. */
export function modifiedInPlace(graph: SsaGraph, op: Op): ReadonlySet<Value> {
  return (graph.memory ? memoryFlow(graph).modifies.get(op) : undefined) ?? new Set();
}

export function pointKey(point: Point): string {
  switch (point.kind) {
    case 'producers':
      return `P:${point.op.id}`;
    case 'operand':
      return `O:${point.op.id}:${point.slot}`;
    case 'argumentProducer':
      return `A:${point.value.id}`;
    case 'consumers':
      return `C:${point.value.id}`;
    case 'exit':
      return `X:${point.op.id}`;
    case 'memory':
      return `M:${point.op.id}`;
    case 'link':
      return `L:${point.way}:${nodeKey(point.from)}>${nodeKey(point.to)}`;
  }
}

/** The node an expansion point belongs to. */
export function pointOwner(point: Point): Node {
  switch (point.kind) {
    case 'producers':
    case 'operand':
    case 'exit':
    case 'memory':
      return { kind: 'op', op: point.op };
    case 'argumentProducer':
      return { kind: 'argument', value: point.value };
    case 'consumers':
      return nodeOfValue(point.value);
    case 'link':
      return point.from;
  }
}

/**
 * The value a loop's terminator carries into one of its region's arguments for
 * the next iteration, and that terminator (see `carriedOperand`). Not when it
 * passes the argument on as it was: only a memref can come back modified.
 */
export function carriedFrom(
  graph: SsaGraph,
  value: Value,
): { value: Value; terminator: Op } | undefined {
  const carried = carriedOperand(graph, value);
  if (carried?.value !== value) return carried;
  return sourcesOf(graph, carried.terminator, value).some((s) => s.modified) ? carried : undefined;
}

/**
 * The terminator carrying a value into a loop's argument. Producer walks go
 * from the argument to that value, past the terminator, which is on the
 * data's path all the same.
 */
export function carrierOf(graph: SsaGraph, node: Node): Node | undefined {
  const from = node.kind === 'argument' ? carriedFrom(graph, node.value) : undefined;
  return from && { kind: 'op', op: from.terminator };
}

/**
 * The arguments a value is carried into: the reverse of `carriedFrom`. Only
 * from inside the loop: a value from outside that the loop yields is used
 * by the loop, as its operands are. A memref modified since it was defined
 * comes from the op that did instead.
 */
export function carriedInto(graph: SsaGraph, value: Value): Value[] {
  const args: Value[] = [];
  for (const use of value.uses) {
    if (use.captured || !sourcesOf(graph, use.site, value).some((s) => !s.modified)) continue;
    for (const arg of argumentsFrom(graph, use.site, value))
      if (arg !== value && !args.includes(arg)) args.push(arg);
  }
  return args;
}

/** The arguments a terminator carries an operand into. */
function argumentsFrom(graph: SsaGraph, terminator: Op, value: Value): Value[] {
  return (terminator.block.region.owner?.regions ?? []).flatMap((region) =>
    (graph.blockArguments.get(region.blocks[0]!) ?? []).filter((arg) => {
      const carried = carriedFrom(graph, arg);
      return carried?.value === value && carried.terminator === terminator;
    }),
  );
}

/** What a block argument stands for: its operand, then what a loop carries into it. */
function argumentSources(graph: SsaGraph, value: Value): Node[] {
  const bound = boundValue(graph, value);
  const carried = carriedFrom(graph, value);
  const self = nodeKey({ kind: 'argument', value });
  return [
    ...(bound && value.def.kind === 'argument' && value.def.binding
      ? sourcesOf(graph, value.def.binding.op, bound)
      : []),
    ...(carried ? sourcesOf(graph, carried.terminator, carried.value) : []),
  ]
    .map((source) => source.node)
    .filter((node) => nodeKey(node) !== self);
}

/** An op's producers: where the values it uses come from. */
function opSources(graph: SsaGraph, op: Op): Node[] {
  return usedValues(graph, op).flatMap((value) =>
    sourcesOf(graph, op, value).map((source) => source.node),
  );
}

/** The ops that use a value as it is where it is defined: not a memref another op modified first. */
function usersOf(graph: SsaGraph, value: Value): Node[] {
  const users =
    (graph.memory ? memoryFlow(graph).fromDefinition.get(value) : undefined) ??
    value.uses.map((use) => use.op);
  return [
    ...users.map((op): Node => ({ kind: 'op', op })),
    ...carriedInto(graph, value).map((arg): Node => ({ kind: 'argument', value: arg })),
  ];
}

/**
 * Where the memrefs an op modifies go: the ops that use them next, the loop
 * arguments they are carried into, and the op around it if they leave its region.
 */
function memoryTargets(graph: SsaGraph, op: Op): Node[] {
  const readers = memoryReaders(graph, op);
  const exit = memoryExit(graph, op);
  return [
    ...readers.map((reader): Node => ({ kind: 'op', op: reader.op })),
    ...readers.flatMap((reader) =>
      argumentsFrom(graph, reader.op, reader.value).map((value): Node => ({
        kind: 'argument',
        value,
      })),
    ),
    ...(exit ? [{ kind: 'op', op: exit.owner } satisfies Node] : []),
  ];
}

/** The nodes one step away along an expansion point's edges. */
export function pointTargets(graph: SsaGraph, point: Point): Node[] {
  switch (point.kind) {
    case 'producers':
      return uniqueNodes(opSources(graph, point.op));
    case 'operand': {
      const value = graph.info[point.op.id]!.operands[point.slot];
      if (!value) return [];
      // Where the name is defined, and for a memref also what last modified it.
      const sources = sourcesOf(graph, point.op, value).map((source) => source.node);
      return uniqueNodes([nodeOfValue(value), ...sources]);
    }
    case 'argumentProducer':
      return uniqueNodes(argumentSources(graph, point.value));
    case 'consumers':
      return uniqueNodes(usersOf(graph, point.value));
    case 'exit': {
      const exit = regionExit(graph, point.op);
      return exit ? [{ kind: 'op', op: exit.owner }] : [];
    }
    case 'memory':
      return uniqueNodes(memoryTargets(graph, point.op));
    case 'link':
      return [point.to];
  }
}

/** Every producer point a node has. */
export function producerPoints(graph: SsaGraph, node: Node): Point[] {
  if (node.kind === 'op')
    return usedValues(graph, node.op).length > 0 ? [{ kind: 'producers', op: node.op }] : [];
  return argumentSources(graph, node.value).length > 0
    ? [{ kind: 'argumentProducer', value: node.value }]
    : [];
}

/** The values a node defines: an op's results, or the argument. */
export function definedValues(graph: SsaGraph, node: Node): Value[] {
  return node.kind === 'op' ? graph.info[node.op.id]!.results : [node.value];
}

/** Every consumer point a node has. */
export function consumerPoints(graph: SsaGraph, node: Node): Point[] {
  const points: Point[] = definedValues(graph, node)
    .filter((v) => v.uses.length > 0)
    .map((value) => ({ kind: 'consumers', value }));
  if (node.kind === 'op' && regionExit(graph, node.op)) points.push({ kind: 'exit', op: node.op });
  if (node.kind === 'op' && memoryTargets(graph, node.op).length > 0)
    points.push({ kind: 'memory', op: node.op });
  return points;
}

/** Producer edges: the nodes this node depends on directly. */
export function producerNeighbours(graph: SsaGraph, node: Node): Node[] {
  return producerPoints(graph, node).flatMap((p) => pointTargets(graph, p));
}

/**
 * Consumer edges: users of the node's values, the loop arguments they are
 * carried into, the region owner its values leave to, and the next users of the
 * memrefs it modifies. Never into a region: a value bound to a region argument
 * (`outs(%5)` to `%out`) is used by the region op, and its body is shown
 * only when opened.
 */
export function consumerNeighbours(graph: SsaGraph, node: Node): Node[] {
  const exit = node.kind === 'op' ? regionExit(graph, node.op) : undefined;
  return uniqueNodes([
    ...definedValues(graph, node).flatMap((v) => usersOf(graph, v)),
    ...(exit ? [{ kind: 'op', op: exit.owner } satisfies Node] : []),
    ...(node.kind === 'op' ? memoryTargets(graph, node.op) : []),
  ]);
}

/**
 * A node's relation to the focus. `loop`: both a producer and a consumer,
 * which only a value carried around a loop through the focus makes it.
 */
export type Role = 'focus' | 'producer' | 'consumer' | 'loop' | 'related';

interface RoleMap {
  roles: Map<string, Role>;
  /** Producers, consumers and loop nodes: the fewest data-flow steps from the focus, either way. */
  levels: Map<string, number>;
  /** The fewest steps up to each node the producer walk reaches; loop nodes are in both. */
  producerLevels: Map<string, number>;
  /** The fewest steps down to each node the consumer walk reaches. */
  consumerLevels: Map<string, number>;
  /** Terminators carrying a value into an argument the producer walk reaches, at its level. */
  carriers: Map<string, number>;
}

const rolesByGraph = new WeakMap<SsaGraph, Map<string, RoleMap>>();

/** A node's name for titles and breadcrumbs: its first value, else the op name. */
export function nodeLabel(graph: SsaGraph, node: Node): string {
  return (
    definedValues(graph, node)[0]?.name ?? (node.kind === 'op' ? node.op.name : node.value.name)
  );
}

/** The op a node shows as: the op itself, or the op declaring a block argument. */
export function nodeOpName(node: Node): string {
  return node.kind === 'op' ? node.op.name : (node.value.region.owner?.name ?? node.value.name);
}

/** The first source line of a node. */
export function nodeLine(node: Node): number {
  return node.kind === 'op' ? node.op.startLine : node.value.span.line;
}

/**
 * Roles relative to the focus in the whole data-flow graph,
 * independent of how a node was revealed: producers are what the focus
 * depends on transitively, consumers what depends on it, loop nodes both;
 * anything else is related.
 */
export function computeRoles(graph: SsaGraph, focus: Node): Map<string, Role> {
  return roleMap(graph, focus).roles;
}

/**
 * How far each producer, consumer and loop node is from the focus: the
 * fewest data-flow steps, so direct producers and consumers are level 1.
 * A loop node's is the nearer of its producer and consumer levels.
 */
export function computeLevels(graph: SsaGraph, focus: Node): Map<string, number> {
  return roleMap(graph, focus).levels;
}

/** Each way's own levels, where a loop node has one in each. */
export function directionLevels(
  graph: SsaGraph,
  focus: Node,
): { producers: Map<string, number>; consumers: Map<string, number> } {
  const map = roleMap(graph, focus);
  return { producers: map.producerLevels, consumers: map.consumerLevels };
}

/**
 * The level of a terminator the producer walk passes by: that of the nearest
 * argument it carries a value into (`carrierOf`). Not a role, as no walk, and
 * so no trace, goes through the terminator.
 */
export function carrierLevel(graph: SsaGraph, focus: Node, node: Node): number | undefined {
  return roleMap(graph, focus).carriers.get(nodeKey(node));
}

/** A loop node's level each way (`↻1` for `%next` is producer 2, consumer 1); undefined for other nodes. */
export function loopLevels(
  graph: SsaGraph,
  focus: Node,
  node: Node,
): { producer: number; consumer: number } | undefined {
  const { producerLevels, consumerLevels } = roleMap(graph, focus);
  const key = nodeKey(node);
  const producer = producerLevels.get(key);
  const consumer = consumerLevels.get(key);
  return producer === undefined || consumer === undefined ? undefined : { producer, consumer };
}

function roleMap(graph: SsaGraph, focus: Node): RoleMap {
  // Roles depend only on the graph and the focus: expand, collapse and undo reuse them.
  let byFocus = rolesByGraph.get(graph);
  if (!byFocus) rolesByGraph.set(graph, (byFocus = new Map()));
  const cached = byFocus.get(nodeKey(focus));
  if (cached) return cached;
  // Breadth first, so a node's level is its shortest distance from the focus.
  const walk = (
    neighbours: (n: Node) => Node[],
    visit?: (node: Node, level: number) => void,
  ): Map<string, number> => {
    const levels = new Map<string, number>();
    const seen = new Set([nodeKey(focus)]);
    let frontier = [focus];
    for (let level = 1; frontier.length > 0; level++) {
      const next: Node[] = [];
      for (const node of frontier) {
        visit?.(node, level - 1);
        for (const neighbour of neighbours(node)) {
          const key = nodeKey(neighbour);
          if (seen.has(key)) continue;
          seen.add(key);
          levels.set(key, level);
          next.push(neighbour);
        }
      }
      frontier = next;
    }
    return levels;
  };
  const carriers = new Map<string, number>();
  const producerLevels = walk(
    (n) => producerNeighbours(graph, n),
    (node, level) => {
      const carrier = carrierOf(graph, node);
      const key = carrier && nodeKey(carrier);
      // The nearest argument it carries into comes first.
      if (key !== undefined && !carriers.has(key)) carriers.set(key, Math.max(level, 1));
    },
  );
  const consumerLevels = walk((n) => consumerNeighbours(graph, n));
  const roles = new Map<string, Role>([[nodeKey(focus), 'focus']]);
  const levels = new Map<string, number>();
  // Reached both ways, a node is on a cycle through the focus: a loop carries it round.
  for (const [key, level] of producerLevels) {
    const down = consumerLevels.get(key);
    roles.set(key, down === undefined ? 'producer' : 'loop');
    levels.set(key, down === undefined ? level : Math.min(level, down));
  }
  for (const [key, level] of consumerLevels) {
    if (roles.has(key)) continue;
    roles.set(key, 'consumer');
    levels.set(key, level);
  }
  const map: RoleMap = { roles, levels, producerLevels, consumerLevels, carriers };
  byFocus.set(nodeKey(focus), map);
  return map;
}

export function roleOf(roles: Map<string, Role>, node: Node): Role {
  return roles.get(nodeKey(node)) ?? 'related';
}

export function uniqueNodes(nodes: Node[]): Node[] {
  const seen = new Set<string>();
  return nodes.filter((n) => {
    const key = nodeKey(n);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
