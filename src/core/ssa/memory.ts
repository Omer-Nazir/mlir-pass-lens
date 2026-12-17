import { Buffers, isInside, isSelect, isView, lastOf } from './buffers';
import type { SsaGraph, Value } from './graph';
import type { Op } from './structure';

/**
 * Where the contents of a memref come from as an op uses it:
 * `line`: under the name the op uses, from the op that last modified it, or
 * from where the name is defined if none did since. `link`: last modified under
 * another name of the same buffer. `next`: modified later in a loop's body, so
 * what the next iteration reads.
 */
export type SourceWay = 'line' | 'link' | 'next';

export interface MemorySource {
  /** The op that modified it; undefined for where the name is defined. */
  op: Op | undefined;
  way: SourceWay;
  /** The name it was modified under, as seen where `op` is; the used name itself for a `line`. */
  as: Value;
}

/** One end of a dependence through memory. */
export interface MemoryLink {
  /** The other op: for a user, the op around it in the region of the op that modified the memref. */
  op: Op;
  /** The memref as its user names it. */
  value: Value;
}

/** How a memref that an op modifies in its regions leaves them, under one of its names outside. */
export interface RegionEnd {
  name: Value;
  /** Which of the op's regions. */
  region: number;
  /** What an op at the region's end using that name would get. */
  sources: MemorySource[];
}

/** Where an op's change to memory leaves its region: the op around it, and the memrefs by their names there. */
export interface MemoryExit {
  owner: Op;
  names: Value[];
}

/** How data flows through memory, for every memref a graph's ops use. */
export interface MemoryFlow {
  /**
   * For each op, and each op around it that the data enters on the way there:
   * the memrefs used, and where their contents come from.
   */
  uses: Map<Op, Map<Value, MemorySource[]>>;
  /** The ops that get a memref as it is where its name is defined, each in the region of the definition. */
  fromDefinition: Map<Value, Op[]>;
  /** For an op that modifies memrefs: the ops that use them next. */
  readers: Map<Op, MemoryLink[]>;
  /** The ops whose changes leave their region, when something uses them after it. */
  exits: Map<Op, MemoryExit>;
  /** For an op with regions that modifies memrefs in them, if something uses them after it. */
  ends: Map<Op, RegionEnd[]>;
  /** The memrefs each op modifies without returning them, by their names where the op is. */
  modifies: Map<Op, Set<Value>>;
}

/** Ops that modify the memref at an operand: which one. The stored value is only read. */
const WRITES_AT: ReadonlyMap<string, number> = new Map([
  ['memref.store', 1],
  ['memref.copy', 1],
  ['memref.atomic_rmw', 1],
  ['memref.generic_atomic_rmw', 0],
  ['affine.store', 1],
  ['affine.vector_store', 1],
  ['vector.transfer_write', 1],
  ['vector.store', 1],
  ['vector.maskedstore', 0],
  ['vector.compressstore', 0],
  ['vector.scatter', 0],
  ['iree_codegen.store_to_buffer', 1],
]);

/** Ops that use a memref but not its contents: its shape, its address, or freeing it. */
const NO_CONTENTS = new Set([
  'memref.dim',
  'memref.rank',
  'memref.dealloc',
  'memref.extract_aligned_pointer_as_index',
]);

/** Ops that modify a memref without reading what it held; a matmul adds to its `outs`. */
const OVERWRITES = /^linalg\.(?:fill|copy)$|^memref\.copy$|store$|store_to_buffer$|write$|scatter$/;

/** Ops without results that modify nothing: terminators, branches between blocks, and hints. */
const PASSES_ON =
  /(?:^|\.)(?:yield|return|condition|in_parallel|terminator|prefetch)$|^cf\.(?:br|cond_br|switch)$/;

const CALL = /(?:^|\.)call(?:_indirect)?$/;

/** Loops whose iterations run one after the other: `scf.forall` and `scf.parallel` have no next one. */
const LOOP = /(?:^|\.)(?:for|while)$/;

/** Whether what an iteration of an op leaves in memory is what its next one starts with. */
export function hasNextIteration(op: Op): boolean {
  return LOOP.test(op.name);
}

/** A change an op makes to a buffer. Compared by identity. */
interface Change {
  op: Op;
  /** The name it was last modified under. */
  as: Value;
  /** Something uses the memref after it. */
  used: boolean;
  /** For an op that does it in its regions. */
  ends: PendingEnd[];
}

interface PendingEnd {
  name: Value;
  region: number;
  found: Found[];
}

/** A source, with the changes it stands for. */
interface Found extends MemorySource {
  changes: readonly Change[];
}

/** What a name's line starts at, and the last change to each of its buffers the line knows of. */
interface Line {
  op: Op | undefined;
  changes: readonly Change[];
  seen: ReadonlyMap<Value, Change | undefined>;
}

/** A read of a buffer not changed yet since the region's start. */
interface EarlyRead {
  site: Op;
  value: Value;
  root: Value;
  /** The buffer's last change then. */
  last: Change | undefined;
}

/** What is known at a point of the text; a region starts from what is known before it. */
class State {
  private readonly last = new Map<Value, Change>();
  private readonly lines = new Map<Value, Line>();
  /** The names each buffer was modified under in this region, the last one last. */
  readonly modified = new Map<Value, Set<Value>>();
  readonly reads: EarlyRead[] = [];

  constructor(private readonly outer: State | undefined) {}

  lastChange(root: Value): Change | undefined {
    return this.last.get(root) ?? this.outer?.lastChange(root);
  }

  line(value: Value): Line | undefined {
    return this.lines.get(value) ?? this.outer?.line(value);
  }

  change(root: Value, change: Change, names: Iterable<Value>): void {
    this.last.set(root, change);
    let modified = this.modified.get(root);
    if (!modified) this.modified.set(root, (modified = new Set()));
    for (const name of names) {
      modified.delete(name);
      modified.add(name);
    }
  }

  setLine(value: Value, line: Line): void {
    this.lines.set(value, line);
  }
}

const flowByGraph = new WeakMap<SsaGraph, MemoryFlow>();

/**
 * How data flows through memory in bufferized IR: an op that modifies a memref
 * is its producer from there on. Ops are read in text order, each region from
 * what is known before its op; a change in a region is one by the op around it,
 * as seen from beside that.
 */
export function memoryFlow(graph: SsaGraph): MemoryFlow {
  let flow = flowByGraph.get(graph);
  if (!flow) flowByGraph.set(graph, (flow = new FlowBuilder(graph).build()));
  return flow;
}

class FlowBuilder {
  private readonly flow: MemoryFlow = {
    uses: new Map(),
    fromDefinition: new Map(),
    readers: new Map(),
    exits: new Map(),
    ends: new Map(),
    modifies: new Map(),
  };
  private readonly buffers: Buffers;
  /** Changes made in regions; an op's come after those of the ops in it. */
  private readonly inRegions: Change[] = [];

  constructor(private readonly graph: SsaGraph) {
    this.buffers = new Buffers(graph);
  }

  build(): MemoryFlow {
    const { scanned, root } = this.graph.structure;
    // Most dumps have only tensors.
    if (!scanned.lines.some((line) => line.includes('memref'))) return this.flow;
    const state = new State(undefined);
    for (const block of root.blocks) for (const op of block.ops) this.visit(op, state, false);
    this.leaveRegions();
    return this.flow;
  }

  private visit(op: Op, state: State, inLoop: boolean): void {
    const { buffers, graph } = this;
    const { operands, results } = graph.info[op.id]!;
    const memrefs = operands.map((value) => value && buffers.isMemref(value));
    const writes = memrefs.some(Boolean) ? this.writesOf(op, memrefs) : new Set<number>();
    operands.forEach((value, i) => {
      if (!value || !memrefs[i]) return;
      if (NO_CONTENTS.has(op.name)) {
        this.record(op, value, [{ op: undefined, way: 'line', as: value, changes: [] }]);
        return;
      }
      this.record(op, value, this.find(state, value));
      if (inLoop && (writes.has(i) ? !OVERWRITES.test(op.name) : this.reads(op, i)))
        for (const root of buffers.roots(value))
          state.reads.push({ site: op, value, root, last: state.lastChange(root) });
    });
    if (op.regions.length > 0) this.visitRegions(op, state, inLoop);
    const written = [...writes].map((i) => operands[i]!);
    if (written.length > 0) {
      this.modify(op, written);
      this.yieldsInto(op, written);
      for (const value of written) {
        const change: Change = { op, as: value, used: false, ends: [] };
        for (const root of buffers.roots(value)) state.change(root, change, [value]);
      }
      this.startLines(state, op, written);
    }
    for (const result of results)
      if (buffers.isMemref(result)) this.define(state, result, buffers.sources(result).length > 0);
  }

  /** Which of an op's operands it modifies the memref of. */
  private writesOf(op: Op, memrefs: readonly (boolean | undefined)[]): Set<number> {
    const { header, results } = this.graph.info[op.id]!;
    const at = WRITES_AT.get(op.name);
    const all = memrefs.flatMap((is, i) => (is ? [i] : []));
    if (at !== undefined) return new Set(all.filter((i) => i === at));
    if (header.operands.some((slot) => slot.group !== 'plain'))
      return new Set(all.filter((i) => header.operands[i]?.group === 'outs'));
    if (CALL.test(op.name)) return new Set(all);
    // An op with regions modifies what the ops in them do.
    const known =
      op.regions.length > 0 || isView(op) || NO_CONTENTS.has(op.name) || PASSES_ON.test(op.name);
    return new Set(known || results.length > 0 ? [] : all);
  }

  /** Whether an op reads the contents of a memref it doesn't modify, and not only passes it on. */
  private reads(op: Op, operand: number): boolean {
    if (isView(op) || isSelect(op) || PASSES_ON.test(op.name)) return false;
    // The stored value: the memref is kept, not what is in it.
    if (op.name === 'memref.store') return false;
    // `iter_args(%acc = %m)`: what reads it is in the region.
    const { header } = this.graph.info[op.id]!;
    return op.regions.length === 0 || header.operands[operand]?.group !== 'plain';
  }

  private visitRegions(op: Op, state: State, inLoop: boolean): void {
    const { buffers, graph } = this;
    const isLoop = hasNextIteration(op);
    // A while loop's second region follows its first; any others are alternatives.
    const inTurn = isLoop && op.regions.length > 1;
    const bodies: State[] = [];
    for (const region of op.regions) {
      const body = new State(inTurn ? (lastOf(bodies) ?? state) : state);
      bodies.push(body);
      for (const block of region.blocks) {
        for (const value of graph.blockArguments.get(block) ?? [])
          if (buffers.isMemref(value)) this.define(body, value, buffers.sources(value).length > 0);
        for (const inner of block.ops) this.visit(inner, body, inLoop || isLoop);
      }
    }
    const outside = (root: Value): boolean => !isInside(root.region, op);
    if (isLoop) this.nextIteration(op, state, bodies, outside);
    if (inLoop)
      for (const read of bodies.flatMap((body) => body.reads))
        if (outside(read.root) && read.last === state.lastChange(read.root)) state.reads.push(read);
    this.leaveWith(op, state, bodies, outside);
  }

  /** What a loop reads before it modifies it comes, after the first iteration, from the one before. */
  private nextIteration(
    loop: Op,
    before: State,
    bodies: readonly State[],
    outside: (root: Value) => boolean,
  ): void {
    const end = lastOf(bodies)!;
    for (const { site, value, root, last } of bodies.flatMap((body) => body.reads)) {
      if (!outside(root) || last !== before.lastChange(root)) continue;
      const change = end.lastChange(root);
      if (!change || change === last) continue;
      for (const name of this.buffers.namesOutside(value, site, loop)) {
        // The loop's own argument gets it from the terminator.
        if (name.at === loop || name.at === change.op || isInside(name.at.block.region, change.op))
          continue;
        this.record(name.at, name.value, [
          { op: change.op, way: 'next', as: change.as, changes: [change] },
        ]);
      }
    }
  }

  /** What the ops in an op's regions modify, if it comes from outside, the op modifies. */
  private leaveWith(
    op: Op,
    state: State,
    bodies: readonly State[],
    outside: (root: Value) => boolean,
  ): void {
    const { buffers, graph } = this;
    const { results } = graph.info[op.id]!;
    const roots = new Set(bodies.flatMap((body) => [...body.modified.keys()]).filter(outside));
    const names = new Set<Value>();
    for (const root of roots) {
      const change: Change = { op, as: root, used: false, ends: [] };
      const returned = results.filter(
        (result) => buffers.isMemref(result) && buffers.roots(result).includes(root),
      );
      const own = new Set<Value>(returned);
      bodies.forEach((body, region) => {
        if (returned.length > 0) return;
        const here = new Set<Value>();
        for (const inner of body.modified.get(root) ?? [])
          for (const { value } of buffers.namesOutside(inner, op, op)) {
            here.add(value);
            own.delete(value);
            own.add(value);
            names.add(value);
          }
        for (const name of here) change.ends.push({ name, region, found: this.find(body, name) });
      });
      change.as = lastOf([...own]) ?? root;
      state.change(root, change, own);
      this.inRegions.push(change);
    }
    if (names.size === 0) return;
    this.modify(op, names);
    this.startLines(state, op, names);
  }

  /** The terminator of a linalg op without results writes what it yields into the `outs`. */
  private yieldsInto(op: Op, written: readonly Value[]): void {
    const block = op.regions[0]?.blocks[0];
    const last = op.regions.length === 1 ? lastOf(block?.ops) : undefined;
    const { header, results } = this.graph.info[op.id]!;
    const outs = header.operands.filter((slot) => slot.group === 'outs').length;
    if (!last || results.length > 0 || outs !== written.length) return;
    const { operands, results: own } = this.graph.info[last.id]!;
    if (own.length === 0 && operands.length === outs)
      this.flow.exits.set(last, { owner: op, names: [...written] });
  }

  /** From here on, `values` are as `op` left them. */
  private startLines(state: State, op: Op, values: Iterable<Value>): void {
    for (const value of values) {
      const seen = this.lastChanges(state, value);
      const changes = [...seen.values()].filter((c): c is Change => c?.op === op);
      state.setLine(value, { op, changes, seen });
    }
  }

  /** A new name: one `derived` from another knows of all changes so far. */
  private define(state: State, value: Value, derived: boolean): void {
    const seen = derived ? this.lastChanges(state, value) : new Map<Value, Change>();
    state.setLine(value, { op: undefined, changes: [], seen });
  }

  private lastChanges(state: State, value: Value): Map<Value, Change | undefined> {
    return new Map(this.buffers.roots(value).map((root) => [root, state.lastChange(root)]));
  }

  private find(state: State, value: Value): Found[] {
    const line = state.line(value);
    const found: Found[] = [{ op: line?.op, way: 'line', as: value, changes: line?.changes ?? [] }];
    // Used before it is defined (broken IR): nothing is known of it.
    if (!line) return found;
    for (const root of this.buffers.roots(value)) {
      const last = state.lastChange(root);
      if (last && last !== line.seen.get(root))
        found.push({ op: last.op, way: 'link', as: last.as, changes: [last] });
    }
    return found;
  }

  /** Notes where an op's memref comes from, also for the ops around it that the data enters. */
  private record(site: Op, value: Value, found: readonly Found[]): void {
    for (const { op: from, way, as, changes } of found) {
      for (const change of changes) change.used = true;
      const home = from ? from.block.region : value.region;
      for (let user = site; ;) {
        this.addUse(user, value, { op: from, way, as });
        const around = user.block.region.owner;
        // Beside it, or in another region of the same op (a while loop's two).
        if (user.block.region === home || !around || isInside(home, around)) {
          if (from) this.addReader(from, { op: user, value });
          else addOnce(this.flow.fromDefinition, value, user);
          break;
        }
        user = around;
      }
    }
  }

  private addUse(user: Op, value: Value, source: MemorySource): void {
    let values = this.flow.uses.get(user);
    if (!values) this.flow.uses.set(user, (values = new Map()));
    const sources = values.get(value);
    if (!sources) values.set(value, [source]);
    else if (!sources.some((s) => s.op === source.op && s.way === source.way)) sources.push(source);
  }

  private addReader(from: Op, reader: MemoryLink): void {
    const readers = this.flow.readers.get(from);
    if (!readers) this.flow.readers.set(from, [reader]);
    else if (!readers.some((r) => r.op === reader.op && r.value === reader.value))
      readers.push(reader);
  }

  private modify(op: Op, values: Iterable<Value>): void {
    let known = this.flow.modifies.get(op);
    if (!known) this.flow.modifies.set(op, (known = new Set()));
    for (const value of values) known.add(value);
  }

  /** The changes that leave their region: those something uses after it. */
  private leaveRegions(): void {
    // Outer ops first: whether one's change is used decides it for those in it.
    for (const change of this.inRegions.reverse()) {
      if (!change.used) continue;
      for (const { name, region, found } of change.ends) {
        const sources = found.map(({ op, way, as }): MemorySource => ({ op, way, as }));
        // A name of two buffers (a select's) ends once.
        if (!this.flow.ends.get(change.op)?.some((e) => e.name === name && e.region === region))
          addTo(this.flow.ends, change.op, { name, region, sources });
        for (const { op, changes } of found) {
          if (!op || !isInside(op.block.region, change.op)) continue;
          for (const inner of changes) inner.used = true;
          const exit = this.flow.exits.get(op);
          if (!exit) this.flow.exits.set(op, { owner: change.op, names: [name] });
          else if (!exit.names.includes(name)) exit.names.push(name);
        }
      }
    }
  }
}

function addTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function addOnce<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  if (!map.get(key)?.includes(value)) addTo(map, key, value);
}
