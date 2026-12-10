import * as vscode from 'vscode';
import {
  argumentOperand,
  canNextConnection,
  hasProducers,
  type Target,
  targetAt,
} from '../../core/nav/actions';
import {
  definedValues,
  type Node,
  nodeKey,
  nodeLabel,
  nodeLine,
  nodeOfValue,
  pointKey,
  producerPoints,
} from '../../core/nav/dataflow';
import { nameAt } from '../../core/nav/focusAt';
import { reachedPath, traceOf, visibleNodes } from '../../core/nav/navState';
import { shownDocLine, sourceAt } from '../../core/nav/render';
import { valueType } from '../../core/nav/valueType';
import { consumersOf, producersOf, type SsaGraph, type Value } from '../../core/ssa/graph';
import type { NavView } from './navView';

/** A document position, passed to commands from hover links. */
export interface HoverPosition {
  uri: string;
  line: number;
  character: number;
}

const COMMANDS = [
  'mlirPassLens.expandProducers',
  'mlirPassLens.expandOperand',
  'mlirPassLens.expandConsumers',
  'mlirPassLens.focusHere',
  'mlirPassLens.goToDefinitionAt',
  'mlirPassLens.traceToFocus',
  'mlirPassLens.nextConnection',
  'mlirPassLens.clearTrace',
  'revealLine',
];

/** Hover contents of a navigation view (SPEC §7.2); it doesn't repeat the badge or the op name. */
export function navHover(view: NavView, position: vscode.Position): vscode.Hover | undefined {
  const source = sourceAt(view.rendered, position.line);
  if (source === undefined) return undefined;
  const graph = view.graph;
  const at: HoverPosition = {
    uri: view.uri.toString(),
    line: position.line,
    character: position.character,
  };
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = { enabledCommands: COMMANDS };
  const visible = visibleNodes(graph, view.state);
  const target = targetAt(graph, source, position.character);
  const name = nameAt(graph, source, position.character);

  const useSite = view.lines.useSites.find(
    (u) => u.line === source && position.character >= u.start && position.character <= u.end,
  );
  if (useSite) {
    const owner = shownDocLine(view.rendered, useSite.owner.startLine);
    const jump =
      owner === undefined
        ? ''
        : ` ${link('Go to owner', 'revealLine', { lineNumber: owner, at: 'center' })}`;
    md.appendMarkdown(
      `\`${useSite.value.name}\` is captured by \`${useSite.owner.name}\`${jump}\n\n`,
    );
  }

  if (name && target?.operand) {
    appendValue(md, graph, name.value, visible);
    const expanded = view.state.points.has(
      pointKey({ kind: 'operand', op: target.operand.op.op, slot: target.operand.slot }),
    );
    if (!expanded) md.appendMarkdown(link('Expand This Operand', 'mlirPassLens.expandOperand', at));
    return new vscode.Hover(md);
  }

  const labelled = name && !name.use ? argumentOperand(graph, name.value) : undefined;
  if (labelled && name) {
    const out = name.value.def.kind === 'argument' && name.value.def.binding?.kind === 'outs';
    md.appendMarkdown(`Stands for \`${labelled.value.name}\`${out ? ' (out)' : ''}\n\n`);
    appendValue(md, graph, labelled.value, visible);
    md.appendMarkdown(link('Go to Definition', 'mlirPassLens.goToDefinitionAt', at));
    return new vscode.Hover(md);
  }

  if (target && view.lines.nodeLines.has(source)) {
    appendNode(md, view, graph, target, visible, at);
    appendTrace(md, view, graph, target.node, at);
  }
  return md.value ? new vscode.Hover(md) : undefined;
}

function appendNode(
  md: vscode.MarkdownString,
  view: NavView,
  graph: SsaGraph,
  target: Target,
  visible: Map<string, Node>,
  at: HoverPosition,
): void {
  const node = target.node;
  if (node.kind === 'op') {
    const producers = producersOf(graph, node.op);
    const shownProducers = producers.filter((p) =>
      visible.has(nodeKey(nodeOfValue(p.value))),
    ).length;
    const consumers = consumersOf(graph, node.op);
    const shownConsumers = consumers.filter((c) =>
      visible.has(nodeKey({ kind: 'op', op: c })),
    ).length;
    md.appendMarkdown(
      `Producers ${shownProducers} / ${producers.length} · consumers ${shownConsumers} / ${consumers.length}\n\n`,
    );
    if (producers.some((p) => p.captured)) {
      md.appendMarkdown(
        `${producers.map((p) => `\`${p.value.name}\`${p.captured ? ' captured' : ''}`).join(', ')}\n\n`,
      );
    }
  }
  const path = reachedPath(graph, view.state, node);
  if (path.length > 0) {
    const parts = [nodeLabel(graph, view.state.focus.node)];
    path.forEach((step, i) => {
      const arrow =
        step.direction === 'producer' ? '←' : step.direction === 'consumer' ? '→' : '⋯ trace ⋯';
      parts.push(`${arrow} ${i === path.length - 1 ? 'here' : nodeLabel(graph, step.node)}`);
    });
    md.appendMarkdown(`Reached: \`${parts.join(' ')}\`\n\n`);
  }
  const links: string[] = [];
  const isFocus = nodeKey(node) === nodeKey(view.state.focus.node);
  const producersExpanded = producerPoints(graph, node).every((p) =>
    view.state.points.has(pointKey(p)),
  );
  if (hasProducers(graph, { ...target, operand: undefined }) && !producersExpanded) {
    links.push(link('Expand Producers', 'mlirPassLens.expandProducers', at));
  }
  const values = definedValues(graph, node).filter((v) => v.uses.length > 0);
  if (
    values.length > 0 &&
    !values.every((v) => view.state.points.has(pointKey({ kind: 'consumers', value: v })))
  ) {
    links.push(link('Expand Consumers', 'mlirPassLens.expandConsumers', at));
  }
  if (!isFocus) {
    links.push(link('Focus Here', 'mlirPassLens.focusHere', at));
    links.push(link('Trace to Focus', 'mlirPassLens.traceToFocus', at));
  }
  if (links.length > 0) md.appendMarkdown(links.join(' · '));
}

/** On a traced op: the breadcrumb `fv ◀ p1 ◀ … ▶ tv`, each step a link (SPEC §5.7, §7.2). */
function appendTrace(
  md: vscode.MarkdownString,
  view: NavView,
  graph: SsaGraph,
  node: Node,
  at: HoverPosition,
): void {
  const trace = traceOf(graph, view.state);
  if (!trace?.nodes.has(nodeKey(node))) return;
  const steps = trace.chain.map((step) => {
    const arrow = step.direction === 'producer' ? '◀ ' : step.direction === 'consumer' ? '▶ ' : '';
    const line = shownDocLine(view.rendered, nodeLine(step.node));
    const label = `\`${nodeLabel(graph, step.node)}\``;
    return (
      arrow +
      (line === undefined ? label : link(label, 'revealLine', { lineNumber: line, at: 'center' }))
    );
  });
  const more = trace.more > 0 ? ` (+${trace.more} more ops on other paths)` : '';
  md.appendMarkdown(`\n\n---\n\nTrace: ${steps.join(' ')}${more}\n\n`);
  const links: string[] = [];
  if (canNextConnection(graph, view.state)) {
    links.push(link('Next Connection', 'mlirPassLens.nextConnection', at));
  }
  links.push(link('Clear Trace', 'mlirPassLens.clearTrace', at));
  md.appendMarkdown(links.join(' · '));
}

function appendValue(
  md: vscode.MarkdownString,
  graph: SsaGraph,
  value: Value,
  visible: Map<string, Node>,
): void {
  const type = valueType(graph, value);
  if (type) md.appendMarkdown(`\`${value.name}: ${type}\`\n\n`);
  const producer = value.def.kind === 'result' ? `\`${value.def.op.name}\`` : 'a block argument';
  const shown = visible.has(nodeKey(nodeOfValue(value))) ? '' : ' (hidden)';
  md.appendMarkdown(`Produced by ${producer}${shown}\n\n`);
}

function link(title: string, command: string, args: unknown): string {
  return `[${title}](command:${command}?${encodeURIComponent(JSON.stringify(args))})`;
}
