import * as vscode from 'vscode';
import { hasProducers, type Target, targetAt } from '../../core/nav/actions';
import {
  definedValues,
  type Node,
  nodeKey,
  nodeOfValue,
  pointKey,
  producerPoints,
} from '../../core/nav/dataflow';
import { nameAt } from '../../core/nav/focusAt';
import { reachedPath, visibleNodes } from '../../core/nav/navState';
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
  'revealLine',
];

/** Hover contents of a navigation view (SPEC §7.2); it doesn't repeat the badge or the op name. */
export function navHover(view: NavView, position: vscode.Position): vscode.Hover | undefined {
  const line = view.rendered.lines[position.line];
  if (!line || line.kind === 'gap') return undefined;
  const graph = view.graph;
  const at: HoverPosition = {
    uri: view.uri.toString(),
    line: position.line,
    character: position.character,
  };
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = { enabledCommands: COMMANDS };
  const visible = visibleNodes(graph, view.state);
  const target = targetAt(graph, line.source, position.character);
  const name = nameAt(graph, line.source, position.character);

  const useSite = view.lines.useSites.find(
    (u) => u.line === line.source && position.character >= u.start && position.character <= u.end,
  );
  if (useSite) {
    const owner = view.rendered.docLineOf.get(useSite.owner.startLine);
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

  if (name && !name.use && name.value.def.kind === 'argument') {
    const binding = name.value.def.binding;
    const operand =
      binding && binding.kind !== 'binding'
        ? graph.info[binding.op.id]!.operands[binding.operand]
        : undefined;
    if (operand) {
      md.appendMarkdown(
        `Stands for \`${operand.name}\`${binding?.kind === 'outs' ? ' (out)' : ''}\n\n`,
      );
      appendValue(md, graph, operand, visible);
      md.appendMarkdown(link('Go to Definition', 'mlirPassLens.goToDefinitionAt', at));
      return new vscode.Hover(md);
    }
  }

  if (target && view.lines.nodeLines.has(line.source))
    appendNode(md, view, graph, target, visible, at);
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
    const parts = [nodeName(graph, view.state.focus.node)];
    path.forEach((step, i) => {
      const arrow = step.direction === 'producer' ? '←' : '→';
      parts.push(`${arrow} ${i === path.length - 1 ? 'here' : nodeName(graph, step.node)}`);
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
  if (!isFocus) links.push(link('Focus Here', 'mlirPassLens.focusHere', at));
  if (links.length > 0) md.appendMarkdown(links.join(' · '));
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

function nodeName(graph: SsaGraph, node: Node): string {
  return (
    definedValues(graph, node)[0]?.name ?? (node.kind === 'op' ? node.op.name : node.value.name)
  );
}

function link(title: string, command: string, args: unknown): string {
  return `[${title}](command:${command}?${encodeURIComponent(JSON.stringify(args))})`;
}
