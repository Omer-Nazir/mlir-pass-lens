import { isHeaderLine } from '../dump/header';
import { buildGraph, type SsaGraph, type Value } from './graph';
import type { Op } from './structure';

/**
 * The graph of one navigation view (SPEC §6 intro): built once, read by
 * every expand, collapse, trace and undo, and rebuilt only when the text
 * actually changes.
 */
export class GraphCache {
  private text: string;
  graph: SsaGraph;
  /** How many times the graph was built, for tests and diagnostics. */
  builds = 1;

  constructor(text: string) {
    this.text = text;
    this.graph = buildGraph(text);
  }

  /** Rebuilds when the text differs; returns whether it did. */
  update(text: string): boolean {
    if (text === this.text) return false;
    this.text = text;
    this.graph = buildGraph(text);
    this.builds++;
    return true;
  }
}

/**
 * Identifies a value across rebuilds: its name plus the name and symbol of
 * every enclosing op, so `%0` in `@f` and `%0` in `@g` stay apart.
 */
export function valueKey(graph: SsaGraph, value: Value): string {
  const owner = value.def.kind === 'result' ? value.def.op.block.region.owner : value.region.owner;
  return `${enclosingKey(graph, owner)}/${value.name}`;
}

/** Finds the value with this key, if it still exists. */
export function findValue(graph: SsaGraph, key: string): Value | undefined {
  return graph.values.find((v) => valueKey(graph, v) === key);
}

/** Identifies an op across rebuilds: its first result's key, or its place among its parent's ops. */
export function opKey(graph: SsaGraph, op: Op): string {
  const first = graph.info[op.id]!.results[0];
  if (first) return valueKey(graph, first);
  const siblings = op.block.ops.filter((o) => o.name === op.name);
  return `${enclosingKey(graph, op.block.region.owner)}/${op.name}#${siblings.indexOf(op)}`;
}

export function findOp(graph: SsaGraph, key: string): Op | undefined {
  return graph.structure.ops.find((op) => opKey(graph, op) === key);
}

function enclosingKey(graph: SsaGraph, op: Op | undefined): string {
  const parts: string[] = [];
  for (let current = op; current; current = current.block.region.owner) {
    const header = graph.structure.scanned.lines[current.startLine] ?? '';
    const symbol = /@[\w$.-]+|@"[^"]*"/.exec(header)?.[0] ?? '';
    parts.unshift(`${current.name}${symbol}`);
  }
  return parts.join('>');
}

/**
 * The lines of the dump that contains `line` (SPEC §5.1, §6): from the line
 * after the header before it to the line before the next header. A text
 * without headers is analysed whole.
 */
export function dumpRangeAt(
  lines: readonly string[],
  line: number,
): { start: number; end: number } {
  let start = 0;
  for (let i = Math.min(line, lines.length - 1); i >= 0; i--) {
    if (isHeaderLine(lines[i]!)) {
      start = i + 1;
      break;
    }
  }
  let end = lines.length - 1;
  for (let i = Math.max(line + 1, start); i < lines.length; i++) {
    if (isHeaderLine(lines[i]!)) {
      end = i - 1;
      break;
    }
  }
  return { start, end };
}
