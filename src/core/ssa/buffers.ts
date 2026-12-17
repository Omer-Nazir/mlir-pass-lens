import { valueType } from '../nav/valueType';
import { boundValue, carriedOperand } from './carried';
import type { SsaGraph, Value } from './graph';
import { regionExit } from './regionExit';
import type { Op, Region } from './structure';

/** Ops whose first result is the same buffer as their first operand, seen differently. */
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
  'memref.extract_strided_metadata',
]);

export function isView(op: Op): boolean {
  return VIEWS.has(op.name);
}

/** An op whose result is one of its operands after the first: `arith.select`. */
export function isSelect(op: Op): boolean {
  return /(?:^|\.)select$/.test(op.name);
}

/**
 * Ops that return no memref, though the type they print after ` : ` is one: the
 * operand's, as in `%x = memref.load %m[%i] : memref<8xf32>`.
 */
const READS_OUT =
  /(?:^|\.)(?:\w*load\w*|dim|rank|transfer_read|gather|\w*atomic_rmw|to_tensor|extract_aligned_pointer_as_index)$/;

/** A name a buffer has under another one, and the op that gives it. */
interface Source {
  value: Value;
  /** The op using `value`: a view, a select, the op a region's argument belongs to, a terminator. */
  at: Op;
}

/**
 * The memref values of a graph, and which of them name the same buffer: a view
 * of a memref, a loop's argument or result standing for it, and one that may be
 * either of two (`arith.select`). Parts of a buffer are not told apart.
 */
export class Buffers {
  private readonly memrefs = new Map<Value, boolean>();
  private readonly rootsOf = new Map<Value, readonly Value[]>();
  /** The first `hal.interface.binding.subspan` of each binding. */
  private readonly bindings = new Map<string, Value>();

  constructor(private readonly graph: SsaGraph) {
    // In text order, so every later name of a binding finds the first.
    for (const { op, results } of graph.info) {
      const key = results[0] && this.bindingOf(op);
      if (key !== undefined && !this.bindings.has(key)) this.bindings.set(key, results[0]!);
    }
  }

  isMemref(value: Value): boolean {
    let known = this.memrefs.get(value);
    if (known === undefined) {
      this.memrefs.set(value, false); // A cycle (broken IR) ends here.
      known = this.findsMemref(value);
      this.memrefs.set(value, known);
    }
    return known;
  }

  private findsMemref(value: Value): boolean {
    const { def } = value;
    if (def.kind === 'argument') {
      const type = valueType(this.graph, value);
      if (type !== undefined) return type.startsWith('memref<');
      const bound = boundValue(this.graph, value);
      return bound !== undefined && this.isMemref(bound);
    }
    const { op, index } = def;
    if (isView(op)) return index === 0;
    if (!this.mentionsMemref(op)) return false;
    const type = valueType(this.graph, value);
    if (type === undefined) return false;
    // `: tensor<8xf32> to memref<8xf32>`: the result's type is the last.
    const last = type.split(/\s(?:to|into)\s/).pop()!;
    return last.startsWith('memref<') && !READS_OUT.test(op.name);
  }

  private mentionsMemref(op: Op): boolean {
    const { lines } = this.graph.structure.scanned;
    for (let line = op.startLine; line <= op.headerEndLine; line++)
      if (lines[line]?.includes('memref')) return true;
    return false;
  }

  private headerOf(op: Op): string {
    return this.graph.structure.scanned.clean.slice(op.startLine, op.headerEndLine + 1).join(' ');
  }

  /** The buffers a memref can be: the values its names lead back to. One, unless it may be either of several. */
  roots(value: Value): readonly Value[] {
    const cached = this.rootsOf.get(value);
    if (cached) return cached;
    const roots = new Set<Value>();
    const seen = new Set([value]);
    const queue = [value];
    for (let next = queue.pop(); next; next = queue.pop()) {
      const known = this.rootsOf.get(next);
      if (known) {
        for (const root of known) roots.add(root);
        continue;
      }
      const sources = this.sources(next);
      if (sources.length === 0) roots.add(this.canonical(next));
      for (const source of sources) {
        if (seen.has(source.value)) continue;
        seen.add(source.value);
        queue.push(source.value);
      }
    }
    // Nothing but a cycle (broken IR): its own buffer.
    const list = roots.size > 0 ? [...roots] : [value];
    this.rootsOf.set(value, list);
    return list;
  }

  /** The memrefs a memref is another name of. */
  sources(value: Value): Source[] {
    const { graph } = this;
    const { def } = value;
    const found: { value: Value | undefined; at: Op }[] = [];
    if (def.kind === 'argument') {
      if (def.binding) found.push({ value: boundValue(graph, value), at: def.binding.op });
      const carried = carriedOperand(graph, value);
      if (carried) found.push({ value: carried.value, at: carried.terminator });
    } else {
      const { op, index } = def;
      const { operands } = graph.info[op.id]!;
      if (isView(op)) found.push({ value: index === 0 ? operands[0] : undefined, at: op });
      else if (isSelect(op))
        for (const operand of operands.slice(1)) found.push({ value: operand, at: op });
      for (const region of op.regions) {
        const last = lastOf(lastOf(region.blocks)?.ops);
        const exit = last && regionExit(graph, last);
        if (exit?.owner === op && exit.operands)
          found.push({ value: exit.operands[index], at: last! });
      }
      // A loop that runs no iteration returns what it was given.
      const entry = op.regions[0]?.blocks[0];
      const carried = (entry ? (graph.blockArguments.get(entry) ?? []) : []).filter(
        (v) => v.def.kind === 'argument' && v.def.declaration.group === 'iter_args',
      );
      const init = carried[index] && boundValue(graph, carried[index]);
      if (init) found.push({ value: init, at: op });
    }
    return found.filter((s): s is Source => s.value !== undefined && this.isMemref(s.value));
  }

  /**
   * The names a memref has outside an op's regions, and the op inside that takes
   * each in: for `%s = memref.subview %m` in a loop, `%m` and the subview.
   */
  namesOutside(value: Value, site: Op, owner: Op): { value: Value; at: Op }[] {
    const names: { value: Value; at: Op }[] = [];
    const seen = new Set([value]);
    const queue = [{ value, at: site }];
    for (let next = queue.pop(); next; next = queue.pop()) {
      if (!isInside(next.value.region, owner)) {
        names.push(next);
        continue;
      }
      for (const source of this.sources(next.value)) {
        if (seen.has(source.value)) continue;
        seen.add(source.value);
        queue.push(source);
      }
    }
    return names;
  }

  /** One value for every name of a binding in a function. */
  private canonical(value: Value): Value {
    const key = value.def.kind === 'result' ? this.bindingOf(value.def.op) : undefined;
    return (key !== undefined && this.bindings.get(key)) || value;
  }

  private bindingOf(op: Op): string | undefined {
    if (op.name !== 'hal.interface.binding.subspan') return undefined;
    const header = this.headerOf(op);
    const binding = /\bbinding\((\d+)\)/.exec(header)?.[1];
    if (binding === undefined) return undefined;
    let around: Op | undefined = op.block.region.owner;
    while (around && !/(?:^|\.)func$/.test(around.name)) around = around.block.region.owner;
    return `${around?.id ?? ''}:${/\bset\((\d+)\)/.exec(header)?.[1] ?? ''}:${binding}`;
  }
}

export function lastOf<T>(list: readonly T[] | undefined): T | undefined {
  return list?.[list.length - 1];
}

/** Whether a region is one of an op's, or nested in one. */
export function isInside(region: Region, owner: Op): boolean {
  for (let at: Region | undefined = region; at; at = at.owner?.block.region)
    if (at.owner === owner) return true;
  return false;
}
