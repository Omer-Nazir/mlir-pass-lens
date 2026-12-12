import { symbolOfLine } from '../dump/header';
import { buildGraph, type GraphOptions, type SsaGraph, type Value } from './graph';
import type { Block, Op } from './structure';

/**
 * The graph of one navigation view: built once, read by
 * every expand, collapse, trace and undo, and rebuilt only when the text
 * actually changes.
 */
export class GraphCache {
  private text: string;
  graph: SsaGraph;
  /** How many times the graph was built, for tests and diagnostics. */
  builds = 1;

  constructor(
    text: string,
    private readonly options: GraphOptions = {},
  ) {
    this.text = text;
    this.graph = buildGraph(text, options);
  }

  private previous: { text: string; graph: SsaGraph } | undefined;

  /** Rebuilds when the text differs; returns whether it did. */
  update(text: string): boolean {
    if (text === this.text) return false;
    this.previous = { text: this.text, graph: this.graph };
    this.text = text;
    this.graph = buildGraph(text, this.options);
    this.builds++;
    return true;
  }

  /** Goes back to the graph before the last update, to keep the last good view. */
  rollback(): void {
    if (!this.previous) return;
    this.text = this.previous.text;
    this.graph = this.previous.graph;
    this.previous = undefined;
  }
}

interface Keys {
  values: Map<string, Value>;
  ops: Map<string, Op>;
  ofValue: Map<Value, string>;
  ofOp: Map<Op, string>;
}

const keysByGraph = new WeakMap<SsaGraph, Keys>();

/**
 * Identity keys for values and ops, built once per graph. Every op on the
 * path from the top is named by its op name, symbol, the region and block it
 * sits in, and its position among same-named siblings there, so `%0` in `@f`
 * and `%0` in `@g`, or `%arg3` in two sibling loops, stay apart. The printer
 * renumbers names per region, so names alone repeat.
 */
function keysOf(graph: SsaGraph): Keys {
  let keys = keysByGraph.get(graph);
  if (keys) return keys;
  keys = { values: new Map(), ops: new Map(), ofValue: new Map(), ofOp: new Map() };
  const blockKey = (block: Block): string =>
    `${block.region.owner ? keys!.ofOp.get(block.region.owner)! : ''}:r${block.region.index}b${block.index}`;

  // Ops come in text order, so an enclosing op always gets its key first.
  const counts = new Map<Block, Map<string, number>>();
  for (const op of graph.structure.ops) {
    const symbol = symbolOfLine(graph.structure.scanned.lines[op.startLine] ?? '');
    const name = symbol === undefined ? op.name : `${op.name}@${symbol}`;
    let perBlock = counts.get(op.block);
    if (!perBlock) counts.set(op.block, (perBlock = new Map()));
    const ordinal = perBlock.get(name) ?? 0;
    perBlock.set(name, ordinal + 1);
    const key = `${blockKey(op.block)}>${name}#${ordinal}`;
    keys.ofOp.set(op, key);
    keys.ops.set(key, op);
  }
  for (const value of graph.values) {
    const block = value.def.kind === 'argument' ? value.def.block : value.def.op.block;
    const key = `${blockKey(block)}/${value.name}`;
    keys.ofValue.set(value, key);
    if (!keys.values.has(key)) keys.values.set(key, value);
  }
  keysByGraph.set(graph, keys);
  return keys;
}

export function valueKey(graph: SsaGraph, value: Value): string {
  return keysOf(graph).ofValue.get(value)!;
}

/** Finds the value with this key, if it still exists. */
export function findValue(graph: SsaGraph, key: string): Value | undefined {
  return keysOf(graph).values.get(key);
}

export function opKey(graph: SsaGraph, op: Op): string {
  return keysOf(graph).ofOp.get(op)!;
}

export function findOp(graph: SsaGraph, key: string): Op | undefined {
  return keysOf(graph).ops.get(key);
}
