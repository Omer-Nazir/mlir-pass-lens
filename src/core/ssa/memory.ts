import { valueType } from '../nav/valueType';
import type { SsaGraph, Value } from './graph';
import type { Op, Region } from './structure';

/** A dependence through memory: the other op, and the buffer as the reader names it. */
export interface MemoryDep {
  op: Op;
  buffer: Value;
}

/** Dependences through memory, between ops as the navigation graph shows them. */
export interface MemoryFlow {
  /** For a reader: the ops whose writes it reads. */
  writers: Map<Op, MemoryDep[]>;
  /** For a writer: the ops that read what it wrote. */
  readers: Map<Op, MemoryDep[]>;
}

/** Ops whose result is the same buffer as their first operand, seen differently. */
const VIEWS = new Set([
  'memref.subview',
  'memref.cast',
  'memref.reinterpret_cast',
  'memref.assume_alignment',
  'memref.expand_shape',
  'memref.collapse_shape',
  'memref.view',
  'memref.transpose',
  'memref.reshape',
  'memref.memory_space_cast',
]);

/** Ops that write the buffer at an operand: which one. */
const WRITES_AT: ReadonlyMap<string, number> = new Map([
  ['memref.store', 1],
  ['memref.copy', 1],
  ['memref.atomic_rmw', 1],
  ['vector.transfer_write', 1],
  ['vector.store', 1],
  ['vector.maskedstore', 0],
]);

/** Ops that use a buffer without reading its data: its shape, or freeing it. */
const NO_ACCESS = new Set([
  'memref.dim',
  'memref.rank',
  'memref.dealloc',
  'memref.extract_strided_metadata',
  'memref.extract_aligned_pointer_as_index',
]);

/** Terminators pass a buffer on to their op's results; that is not a read. */
function passesOn(op: Op): boolean {
  return /(?:^|\.)(?:yield|return|condition)$/.test(op.name) || op.name === 'scf.in_parallel';
}

const flowByGraph = new WeakMap<SsaGraph, MemoryFlow>();

/**
 * How data flows through memory in bufferized IR: an op reading a buffer
 * depends on the op that last wrote it before it in the text. A buffer is a
 * memref value with its views (subviews, casts, …) and the loop arguments
 * bound to it; overlapping parts are not told apart. A write inside a loop
 * is a write by the loop, as seen from beside it.
 */
export function memoryFlow(graph: SsaGraph): MemoryFlow {
  const cached = flowByGraph.get(graph);
  if (cached) return cached;
  const flow: MemoryFlow = { writers: new Map(), readers: new Map() };
  flowByGraph.set(graph, flow);

  const types = new Map<Value, boolean>();
  const isMemref = (value: Value): boolean => {
    let known = types.get(value);
    if (known === undefined) {
      known = valueType(graph, value)?.startsWith('memref<') ?? false;
      types.set(value, known);
    }
    return known;
  };
  const roots = new Map<Value, Value>();
  const rootOf = (value: Value): Value => {
    const cachedRoot = roots.get(value);
    if (cachedRoot) return cachedRoot;
    roots.set(value, value); // A cycle (broken IR) ends here.
    const root = (() => {
      const def = value.def;
      if (def.kind === 'argument') {
        const binding = def.binding;
        const bound = binding && graph.info[binding.op.id]!.operands[binding.operand];
        return bound ? rootOf(bound) : value;
      }
      const info = graph.info[def.op.id]!;
      if (VIEWS.has(def.op.name)) {
        const source = info.operands[0];
        return source ? rootOf(source) : value;
      }
      // A loop's result is the buffer its loop-carried argument stands for.
      const carried = loopCarried(graph, def.op)[def.index];
      return carried ? rootOf(carried) : value;
    })();
    roots.set(value, root);
    return root;
  };
  const buffer = (value: Value | undefined): value is Value =>
    value !== undefined && (isMemref(value) || isMemref(rootOf(value)));

  const { lines } = graph.structure.scanned;
  // An op using a buffer prints a memref type in its header: most ops of a tensor dump skip the rest.
  const mentionsMemref = (op: Op): boolean => {
    for (let line = op.startLine; line <= op.headerEndLine; line++)
      if (lines[line]?.includes('memref')) return true;
    return false;
  };
  const lastWriter = new Map<Value, Op>();
  const pairs: { writer: Op; reader: Op; via: Value }[] = [];
  for (const info of graph.info) {
    const { op } = info;
    if (VIEWS.has(op.name) || NO_ACCESS.has(op.name) || passesOn(op) || !mentionsMemref(op))
      continue;
    const bound = boundOperands(graph, op);
    const writeAt = WRITES_AT.get(op.name);
    const writes: Value[] = [];
    info.operands.forEach((value, index) => {
      if (!buffer(value) || bound.has(index)) return;
      const slot = info.header.operands[index];
      const isWrite = index === writeAt || slot?.group === 'outs';
      // `outs` is read as well as written: a matmul accumulates into it.
      const isRead = index !== writeAt;
      const root = rootOf(value);
      const writer = lastWriter.get(root);
      if (isRead && writer) pairs.push({ writer, reader: op, via: value });
      if (isWrite) writes.push(root);
    });
    for (const root of writes) lastWriter.set(root, op);
  }

  for (const { writer, reader, via } of pairs) {
    const lifted = lift(writer, reader);
    if (!lifted || lifted.writer === lifted.reader) continue;
    add(flow.writers, lifted.reader, { op: lifted.writer, buffer: via });
    add(flow.readers, lifted.writer, { op: lifted.reader, buffer: via });
  }
  return flow;
}

/** For each result of a loop, the operand its loop-carried block argument is bound to. */
function loopCarried(graph: SsaGraph, op: Op): (Value | undefined)[] {
  const entry = op.regions[0]?.blocks[0];
  const args = entry ? (graph.blockArguments.get(entry) ?? []) : [];
  return args
    .filter((a) => a.def.kind === 'argument' && a.def.binding?.kind === 'binding')
    .map((a) => {
      const binding = a.def.kind === 'argument' ? a.def.binding : undefined;
      return binding && graph.info[binding.op.id]!.operands[binding.operand];
    });
}

/**
 * Operands a loop binds to its region's arguments (`iter_args`,
 * `shared_outs`): passed on, not read by the loop itself. A linalg op's
 * `ins`/`outs` stand for elements, and are its own reads and writes.
 */
function boundOperands(graph: SsaGraph, op: Op): Set<number> {
  const bound = new Set<number>();
  for (const region of op.regions)
    for (const block of region.blocks)
      for (const arg of graph.blockArguments.get(block) ?? [])
        if (
          arg.def.kind === 'argument' &&
          arg.def.binding?.op === op &&
          arg.def.binding.kind === 'binding'
        )
          bound.add(arg.def.binding.operand);
  return bound;
}

/** Both ops as seen from the innermost region holding both: each, or the op around it there. */
function lift(writer: Op, reader: Op): { writer: Op; reader: Op } | undefined {
  const regions = (op: Op): Region[] => {
    const list: Region[] = [];
    for (let at: Op | undefined = op; at; at = at.block.region.owner) list.push(at.block.region);
    return list;
  };
  const around = new Set(regions(writer));
  const common = regions(reader).find((r) => around.has(r));
  if (!common) return undefined;
  const inCommon = (op: Op): Op | undefined => {
    for (let at: Op | undefined = op; at; at = at.block.region.owner)
      if (at.block.region === common) return at;
    return undefined;
  };
  const w = inCommon(writer);
  const r = inCommon(reader);
  return w && r ? { writer: w, reader: r } : undefined;
}

function add(map: Map<Op, MemoryDep[]>, key: Op, dep: MemoryDep): void {
  const list = map.get(key);
  if (!list) map.set(key, [dep]);
  else if (!list.some((d) => d.op === dep.op && d.buffer === dep.buffer)) list.push(dep);
}
