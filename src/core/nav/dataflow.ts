import { producersOf, type SsaGraph, type Value } from '../ssa/graph';
import { type MemoryDep, memoryFlow } from '../ssa/memory';
import { regionExit, whileLoop } from '../ssa/regionExit';
import type { Op } from '../ssa/structure';

/**
 * A node of the navigation graph: an op, or a block argument (which has no
 * producer op and is shown where it is declared).
 */
export type Node = { kind: 'op'; op: Op } | { kind: 'argument'; value: Value };

export function nodeKey(node: Node): string {
  return node.kind === 'op' ? `op:${node.op.id}` : `arg:${node.value.id}`;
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
 * whose values leave its region (on to the region's owner), or an op whose
 * writes to memory others read.
 */
export type Point =
  | { kind: 'producers'; op: Op }
  | { kind: 'operand'; op: Op; slot: number }
  | { kind: 'argumentProducer'; value: Value }
  | { kind: 'consumers'; value: Value }
  | { kind: 'exit'; op: Op }
  | { kind: 'memory'; op: Op };

/** Whether a point leads to consumers rather than producers. */
export function isConsumerPoint(point: Point): boolean {
  return point.kind === 'consumers' || point.kind === 'exit' || point.kind === 'memory';
}

/** The ops whose writes to memory this op reads, unless the graph leaves memory out. */
export function memoryWriters(graph: SsaGraph, op: Op): MemoryDep[] {
  return graph.memory ? (memoryFlow(graph).writers.get(op) ?? []) : [];
}

/** The ops that read what this op wrote to memory, unless the graph leaves memory out. */
export function memoryReaders(graph: SsaGraph, op: Op): MemoryDep[] {
  return graph.memory ? (memoryFlow(graph).readers.get(op) ?? []) : [];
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
  }
}

/** The value a bound block argument stands for (`%acc` → `%init`), if any. */
export function boundValue(graph: SsaGraph, value: Value): Value | undefined {
  if (value.def.kind !== 'argument' || !value.def.binding) return undefined;
  const { op, operand } = value.def.binding;
  return graph.info[op.id]!.operands[operand];
}

/**
 * The value a loop's terminator carries into one of its region's arguments
 * for the next iteration: `%next` for `%acc` in
 * `scf.for ... iter_args(%acc = %init)` ending in `scf.yield %next`. In a
 * while loop, `scf.yield` carries its operands back into the `before`
 * region's arguments, and `scf.condition` passes those after the condition on
 * to the `do` region's. Matched by position; none when the terminator's
 * operands don't match the arguments one to one, or it passes the argument
 * itself.
 */
export function carriedValue(graph: SsaGraph, value: Value): Value | undefined {
  return carriedFrom(graph, value)?.value;
}

/** What `carriedValue` gives, and the terminator passing it (`scf.yield`, `scf.condition`). */
export function carriedFrom(
  graph: SsaGraph,
  value: Value,
): { value: Value; terminator: Op } | undefined {
  if (value.def.kind !== 'argument') return undefined;
  const { block, declaration, binding } = value.def;
  const owner = block.region.owner;
  if (!owner) return undefined;
  let args: Value[];
  let operands: (Value | undefined)[];
  let terminator: Op | undefined;
  const loop = whileLoop(graph, owner);
  if (loop) {
    if (block !== loop.before && block !== loop.after) return undefined;
    terminator = block === loop.before ? loop.yield : loop.condition;
    args = graph.blockArguments.get(block) ?? [];
    operands = graph.info[terminator.id]!.operands.slice(terminator === loop.condition ? 1 : 0);
  } else {
    if (declaration.group !== 'iter_args' || binding?.kind !== 'binding' || binding.op !== owner)
      return undefined;
    terminator = block.ops[block.ops.length - 1];
    if (!terminator || regionExit(graph, terminator)?.owner !== owner) return undefined;
    args = (graph.blockArguments.get(block) ?? []).filter(
      (v) => v.def.kind === 'argument' && v.def.declaration.group === 'iter_args',
    );
    operands = graph.info[terminator.id]!.operands;
  }
  if (operands.length !== args.length) return undefined;
  const next = operands[args.indexOf(value)];
  return next && next !== value ? { value: next, terminator } : undefined;
}

/**
 * The arguments a value is carried into: the reverse of `carriedValue`. Only
 * from inside the loop: a value from outside that the loop yields is used
 * by the loop, as its operands are.
 */
export function carriedInto(graph: SsaGraph, value: Value): Value[] {
  const args: Value[] = [];
  for (const use of value.uses) {
    if (use.captured) continue;
    for (const region of use.site.block.region.owner?.regions ?? [])
      for (const arg of graph.blockArguments.get(region.blocks[0]!) ?? [])
        if (!args.includes(arg) && carriedValue(graph, arg) === value) args.push(arg);
  }
  return args;
}

/** What a block argument stands for: its operand, then what a loop carries into it. */
function argumentSources(graph: SsaGraph, value: Value): Value[] {
  return [boundValue(graph, value), carriedValue(graph, value)].filter(
    (v): v is Value => v !== undefined,
  );
}

/** The nodes one step away along an expansion point's edges. */
export function pointTargets(graph: SsaGraph, point: Point): Node[] {
  switch (point.kind) {
    case 'producers':
      return uniqueNodes([
        ...producersOf(graph, point.op).map((p) => nodeOfValue(p.value)),
        ...memoryWriters(graph, point.op).map((d): Node => ({ kind: 'op', op: d.op })),
      ]);
    case 'operand': {
      const value = graph.info[point.op.id]!.operands[point.slot];
      return value ? [nodeOfValue(value)] : [];
    }
    case 'argumentProducer':
      return uniqueNodes(argumentSources(graph, point.value).map(nodeOfValue));
    case 'consumers':
      return uniqueNodes([
        ...point.value.uses.map((u): Node => ({ kind: 'op', op: u.op })),
        ...carriedInto(graph, point.value).map((value): Node => ({ kind: 'argument', value })),
      ]);
    case 'exit': {
      const exit = regionExit(graph, point.op);
      return exit ? [{ kind: 'op', op: exit.owner }] : [];
    }
    case 'memory':
      return uniqueNodes(memoryReaders(graph, point.op).map((d) => ({ kind: 'op', op: d.op })));
  }
}

/** Every producer point a node has. */
export function producerPoints(graph: SsaGraph, node: Node): Point[] {
  if (node.kind === 'op')
    return producersOf(graph, node.op).length > 0 || memoryWriters(graph, node.op).length > 0
      ? [{ kind: 'producers', op: node.op }]
      : [];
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
  if (node.kind === 'op' && memoryReaders(graph, node.op).length > 0)
    points.push({ kind: 'memory', op: node.op });
  return points;
}

/** Producer edges: the nodes this node depends on directly. */
export function producerNeighbours(graph: SsaGraph, node: Node): Node[] {
  return producerPoints(graph, node).flatMap((p) => pointTargets(graph, p));
}

/**
 * Consumer edges: users of the node's values, the loop arguments they are
 * carried into, the region owner its values leave to, and readers of what
 * it wrote to memory. Never into a region: a value bound to a region argument
 * (`outs(%5)` to `%out`) is used by the region op, and its body is shown
 * only when opened.
 */
export function consumerNeighbours(graph: SsaGraph, node: Node): Node[] {
  const exit = node.kind === 'op' ? regionExit(graph, node.op) : undefined;
  return uniqueNodes([
    ...definedValues(graph, node).flatMap((v) => [
      ...v.uses.map((u): Node => ({ kind: 'op', op: u.op })),
      ...carriedInto(graph, v).map((value): Node => ({ kind: 'argument', value })),
    ]),
    ...(exit ? [{ kind: 'op', op: exit.owner } satisfies Node] : []),
    ...(node.kind === 'op'
      ? memoryReaders(graph, node.op).map((d): Node => ({ kind: 'op', op: d.op }))
      : []),
  ]);
}

export type Role = 'focus' | 'producer' | 'consumer' | 'related';

interface RoleMap {
  roles: Map<string, Role>;
  /** Producers and consumers: the fewest data-flow steps from the focus. */
  levels: Map<string, number>;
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
 * depends on transitively, consumers what depends on it; anything else is
 * related.
 */
export function computeRoles(graph: SsaGraph, focus: Node): Map<string, Role> {
  return roleMap(graph, focus).roles;
}

/**
 * How far each producer and consumer is from the focus: the fewest
 * data-flow steps, so direct producers and consumers are level 1.
 */
export function computeLevels(graph: SsaGraph, focus: Node): Map<string, number> {
  return roleMap(graph, focus).levels;
}

function roleMap(graph: SsaGraph, focus: Node): RoleMap {
  // Roles depend only on the graph and the focus: expand, collapse and undo reuse them.
  let byFocus = rolesByGraph.get(graph);
  if (!byFocus) rolesByGraph.set(graph, (byFocus = new Map()));
  const cached = byFocus.get(nodeKey(focus));
  if (cached) return cached;
  const map: RoleMap = { roles: new Map(), levels: new Map() };
  byFocus.set(nodeKey(focus), map);
  const { roles, levels } = map;
  // Breadth first, so a node's level is its shortest distance from the focus.
  // Each walk goes through nodes the other reached first (around a loop, a
  // node can be both), but the first role a node gets is the one it keeps.
  const walk = (neighbours: (n: Node) => Node[], role: Role): void => {
    const seen = new Set([nodeKey(focus)]);
    let frontier = [focus];
    for (let level = 1; frontier.length > 0; level++) {
      const next: Node[] = [];
      for (const node of frontier) {
        for (const neighbour of neighbours(node)) {
          const key = nodeKey(neighbour);
          if (seen.has(key)) continue;
          seen.add(key);
          if (!roles.has(key)) {
            roles.set(key, role);
            levels.set(key, level);
          }
          next.push(neighbour);
        }
      }
      frontier = next;
    }
  };
  roles.set(nodeKey(focus), 'focus');
  walk((n) => producerNeighbours(graph, n), 'producer');
  walk((n) => consumerNeighbours(graph, n), 'consumer');
  return map;
}

export function roleOf(roles: Map<string, Role>, node: Node): Role {
  return roles.get(nodeKey(node)) ?? 'related';
}

function uniqueNodes(nodes: Node[]): Node[] {
  const seen = new Set<string>();
  return nodes.filter((n) => {
    const key = nodeKey(n);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
