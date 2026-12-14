import { stripLocations } from '../dump/locations';
import { type BadgeWay, canOpenRegion, isExpanded } from '../nav/actions';
import {
  boundValue,
  carriedValue,
  consumerPoints,
  type Node,
  nodeKey,
  memoryWriters,
  nodeLine,
  nodeOfValue,
  nodeOpName,
  producerPoints,
} from '../nav/dataflow';
import { type NavState, traceOf, visibleNodes } from '../nav/navState';
import { valueType } from '../nav/valueType';
import type { SsaGraph, Value } from '../ssa/graph';
import { regionExit } from '../ssa/regionExit';
import { shortOpName } from './shortOpName';
import type { Op } from '../ssa/structure';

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
  focus: boolean;
  traced: boolean;
  /** The op's header as written (locations dropped, long ones cut), or what declares the argument. */
  summary: string;
  types: TypedName[];
  /** First source line, relative to the dump. */
  line: number;
  /** The nearest enclosing region op that is also visible. */
  parent: string | undefined;
}

/**
 * `use`: an operand. `binding`: a region argument standing for an operand
 * (`ins`/`outs`, a dispatch's operands, `iter_args`), or for `iter_args`
 * the value the loop's terminator carries back into it. `capture`: a value
 * used inside an op's region but defined outside it. `exit`: a terminator
 * handing a value out of its region to the owner's result. `memory`: an op
 * reading a buffer another op wrote before it (`value` names the buffer).
 */
export type EdgeKind = 'use' | 'binding' | 'capture' | 'exit' | 'memory';

/** Data flows from `source` to `target`. */
export interface GraphEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  /** The value that flows. */
  value: string;
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** The nodes a navigation view shows, in source order, and the data flow between them. */
export function graphModel(graph: SsaGraph, state: NavState): GraphModel {
  const visible = visibleNodes(graph, state);
  const traced = traceOf(graph, state)?.nodes;
  const focusKey = state.focus && nodeKey(state.focus.node);
  const ordered = [...visible.values()].sort((a, b) => nodeLine(a) - nodeLine(b) || order(a, b));

  const nodes = ordered.map((node): GraphNode => {
    const id = nodeKey(node);
    const ways: BadgeWay[] = [
      ...(producerPoints(graph, node).length > 0 ? (['producers'] as const) : []),
      ...(consumerPoints(graph, node).length > 0 ? (['consumers'] as const) : []),
    ];
    return {
      id,
      kind: node.kind,
      label: label(graph, node),
      ways,
      expanded: ways.filter((way) => isExpanded(state, node, way)),
      region: state.opened.has(id) ? 'open' : canOpenRegion(state, node) ? 'closed' : undefined,
      focus: id === focusKey,
      traced: traced?.has(id) ?? false,
      summary: summary(graph, node),
      types: definedTyped(graph, node),
      line: nodeLine(node),
      parent: enclosingVisible(visible, node),
    };
  });

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const link = (source: string, target: string, kind: EdgeKind, value: Value): void => {
    // One edge per value and user: `%a` used twice by one op is one arrow.
    const key = `${source}>${target}:${value.id}`;
    if (!visible.has(source) || !visible.has(target) || seen.has(key)) return;
    seen.add(key);
    edges.push({ source, target, kind, value: value.name });
  };
  const add = (from: Value, target: string, kind: EdgeKind): void =>
    link(nodeKey(nodeOfValue(from)), target, kind, from);
  for (const node of ordered) {
    const id = nodeKey(node);
    if (node.kind === 'argument') {
      const bound = boundValue(graph, node.value);
      if (bound) add(bound, id, 'binding');
      const carried = carriedValue(graph, node.value);
      if (carried) add(carried, id, 'binding');
      continue;
    }
    const info = graph.info[node.op.id]!;
    for (const value of info.operands) if (value) add(value, id, 'use');
    // A value that is also a plain operand already has its arrow.
    for (const value of info.captures) add(value, id, 'capture');
    for (const dep of memoryWriters(graph, node.op))
      link(nodeKey({ kind: 'op', op: dep.op }), id, 'memory', dep.buffer);
    const exit = regionExit(graph, node.op);
    // Named after the result it becomes, one arrow per result.
    for (const result of exit?.results ?? [])
      link(id, nodeKey(nodeOfValue(result)), 'exit', result);
  }
  return { nodes, edges };
}

/** Ops before arguments on a shared line, then by id: a stable order. */
function order(a: Node, b: Node): number {
  if (a.kind !== b.kind) return a.kind === 'op' ? -1 : 1;
  const id = (n: Node): number => (n.kind === 'op' ? n.op.id : n.value.id);
  return id(a) - id(b);
}

/** `%0 = arith.addf`, `%5:2 = scf.for`, `func.return`; an argument's own name. */
function label(graph: SsaGraph, node: Node): string {
  if (node.kind === 'argument') return node.value.name;
  const results = graph.info[node.op.id]!.header.results;
  const names = results.map((r) => (r.count > 1 ? `${r.name}:${r.count}` : r.name)).join(', ');
  const name = shortOpName(node.op.name);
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

function enclosingVisible(visible: Map<string, Node>, node: Node): string | undefined {
  let owner: Op | undefined =
    node.kind === 'op' ? node.op.block.region.owner : node.value.region.owner;
  for (; owner; owner = owner.block.region.owner) {
    const key = nodeKey({ kind: 'op', op: owner });
    if (visible.has(key)) return key;
  }
  return undefined;
}
