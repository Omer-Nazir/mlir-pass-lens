import * as vscode from 'vscode';
import {
  argumentOperand,
  applicableActions,
  type BadgeWay,
  canNextConnection,
  type Levels,
  type Target,
  targetAt,
} from '../../core/nav/actions';
import {
  consumerPoints,
  loopLevels,
  memoryReaders,
  memoryWriters,
  type Node,
  nodeKey,
  nodeLabel,
  nodeLine,
  nodeOfValue,
  producerPoints,
} from '../../core/nav/dataflow';
import { nameAt, opAtLine } from '../../core/nav/focusAt';
import { lastModified } from '../../core/nav/lastModified';
import { locations } from '../../core/nav/opLocations';
import { bodyOpCount } from '../../core/nav/regions';
import { reachedPath, traceOf, visibleNodes } from '../../core/nav/navState';
import { shownDocLine, sourceAt } from '../../core/nav/render';
import { valueType } from '../../core/nav/valueType';
import type { SsaGraph, Value } from '../../core/ssa/graph';
import type { MemoryLink } from '../../core/ssa/memory';
import type { Op } from '../../core/ssa/structure';
import { isRecord } from '../../core/typeGuards';
import type { NavView } from './navView';
import { viewNumber } from './navDocuments';

/** A document position, passed to commands from hover links. */
export interface HoverPosition {
  /** The view's number. */
  view: number;
  line: number;
  character: number;
}

/**
 * Where a hover link asks a command to act. Undefined, for the cursor, from a
 * key or the palette, and from a menu, where VS Code passes the document's URI.
 */
export function hoverPosition(argument: unknown): HoverPosition | undefined {
  if (!isRecord(argument)) return undefined;
  const { view, line, character } = argument;
  return typeof view === 'number' && typeof line === 'number' && typeof character === 'number'
    ? { view, line, character }
    : undefined;
}

/** An Expand Levels link: where, which way, and how deep (or ask). */
export interface LevelsLink extends HoverPosition {
  way: BadgeWay;
  levels: Levels | 'custom';
}

const COMMANDS = [
  'mlirPassLens.expandProducers',
  'mlirPassLens.expandLevels',
  'mlirPassLens.expandOperand',
  'mlirPassLens.expandConsumers',
  'mlirPassLens.collapseProducers',
  'mlirPassLens.collapseConsumers',
  'mlirPassLens.focusHere',
  'mlirPassLens.openInGraph',
  'mlirPassLens.hide',
  'mlirPassLens.unhide',
  'mlirPassLens.toggleSelect',
  'mlirPassLens.openRegion',
  'mlirPassLens.closeRegion',
  'mlirPassLens.goToDefinitionAt',
  'mlirPassLens.traceToFocus',
  'mlirPassLens.nextConnection',
  'mlirPassLens.clearTrace',
  'revealLine',
];

/**
 * Hover contents of a navigation view: only on names, never on a whole op.
 * The range is the name, so the hover closes once the mouse leaves both it
 * and the hover.
 */
export function navHover(view: NavView, position: vscode.Position): vscode.Hover | undefined {
  const source = sourceAt(view.rendered, position.line);
  if (source === undefined) return undefined;
  const graph = view.graph;
  const at: HoverPosition = {
    view: viewNumber(view.uri),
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
  const range = name && new vscode.Range(position.line, name.start, position.line, name.end);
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

  // A hidden node shown faded: nothing but Unhide applies to it.
  if (target && view.showsHidden && view.state.hidden.has(nodeKey(target.node))) {
    md.appendMarkdown(`Hidden · ${link('Unhide', 'mlirPassLens.unhide', at)}`);
    return new vscode.Hover(md, range);
  }

  const opHover = !name && opNameHover(view, source, position.character, at);
  if (opHover) return opHover;

  if (name && target?.operand) {
    appendValue(md, graph, name.value, visible);
    appendLastModified(md, view, target.operand.op.op, name.value, visible);
    if (applicableActions(graph, view.state, target).expandOperand)
      md.appendMarkdown(link('Expand This Operand', 'mlirPassLens.expandOperand', at));
    return new vscode.Hover(md, range);
  }

  const labelled = name && !name.use ? argumentOperand(graph, name.value) : undefined;
  if (labelled && name) {
    const out = name.value.def.kind === 'argument' && name.value.def.binding?.kind === 'outs';
    md.appendMarkdown(`Stands for \`${labelled.value.name}\`${out ? ' (out)' : ''}\n\n`);
    appendValue(md, graph, labelled.value, visible);
    const user = labelled.target.operand?.op.op;
    if (user) appendLastModified(md, view, user, labelled.value, visible);
    md.appendMarkdown(link('Go to Definition', 'mlirPassLens.goToDefinitionAt', at));
    return new vscode.Hover(md, range);
  }

  if (name && target && !name.use) {
    if (name.value.def.kind === 'result' && view.lines.nodeLines.has(source)) {
      // A result name of a shown op: the action menu.
      appendMenu(md, view, target, at);
      appendTrace(md, view, graph, target.node, at);
    } else if (!visible.has(nodeKey(target.node))) {
      // A value not in the view (in a gap, hidden, inside a folded body)
      // can still become the focus or be traced to it.
      // Before there is a focus, there is nothing to trace to, but the
      // value can open as the focus of a graph.
      if (target.node.kind === 'op') md.appendMarkdown(hiddenLocation(view, target.node.op));
      md.appendMarkdown(
        [
          link('Focus', 'mlirPassLens.focusHere', at),
          view.state.focus
            ? link('Trace', 'mlirPassLens.traceToFocus', at)
            : link('Graph', 'mlirPassLens.openInGraph', at),
          probeLink(view, target.node, at),
        ].join(' · '),
      );
    }
  }
  if (!md.value) return undefined;
  if (range) return new vscode.Hover(md, range);
  return useSite
    ? new vscode.Hover(
        md,
        new vscode.Range(position.line, useSite.start, position.line, useSite.end),
      )
    : undefined;
}

/** On a memref: the ops that last modified it before `user`, each with a link to its line. */
function appendLastModified(
  md: vscode.MarkdownString,
  view: NavView,
  user: Op,
  value: Value,
  visible: ReadonlyMap<string, Node>,
): void {
  const changes = lastModified(view.graph, user, value, (op) =>
    visible.has(nodeKey({ kind: 'op', op })),
  );
  if (changes.length === 0) return;
  const named = changes.slice(0, MEMORY_NAMED).map(({ op, as, way }) => {
    const name = as === value ? '' : ` as \`${as.name}\``;
    const doc = view.rendered.docLineOf.get(op.startLine);
    const line =
      doc === undefined
        ? ''
        : ` at ${link(`line ${doc + 1}`, 'revealLine', { lineNumber: doc, at: 'center' })}`;
    return `\`${op.name}\`${name}${line}${way === 'next' ? ', in the iteration before' : ''}`;
  });
  const more = changes.length - MEMORY_NAMED;
  md.appendMarkdown(
    `Last modified by ${named.join('; ')}${more > 0 ? ` and ${more} more` : ''}\n\n`,
  );
}

/** At most this many ops are named per way; the rest are counted. */
const MEMORY_NAMED = 3;

/** Which buffers an op reads after another wrote them, and which of its writes others read. */
function appendMemory(md: vscode.MarkdownString, view: NavView, node: Node): void {
  if (node.kind !== 'op') return;
  const name = (op: Op) => `\`${nodeLabel(view.graph, { kind: 'op', op })}\``;
  const list = (deps: MemoryLink[], verb: string): string | undefined => {
    if (deps.length === 0) return undefined;
    const named = deps
      .slice(0, MEMORY_NAMED)
      .map((d) => `\`${d.value.name}\` ${verb} ${name(d.op)}`);
    const more = deps.length - MEMORY_NAMED;
    return named.join(', ') + (more > 0 ? ` and ${more} more` : '');
  };
  const reads = list(memoryWriters(view.graph, node.op), 'written by');
  const writes = list(memoryReaders(view.graph, node.op), 'read by');
  const parts = [reads && `reads ${reads}`, writes && `writes ${writes}`].filter(Boolean);
  if (parts.length > 0) md.appendMarkdown(`Memory: ${parts.join('; ')}\n\n`);
}

/**
 * How the op was reached from the focus, then `▲ Expand · ▼ Collapse ·
 * Focus · Trace · Hide`: the producers of the op, the consumers of this
 * result, each offered as whichever of expand and collapse applies. The
 * focus itself has only the first two, and Graph. Before there is a focus,
 * Graph takes Trace's place. Probe is on all of them.
 */
function appendMenu(
  md: vscode.MarkdownString,
  view: NavView,
  target: Target,
  at: HoverPosition,
): void {
  const path = reachedPath(view.graph, view.state, target.node);
  const focus = view.state.focus;
  if (path.length > 0 && focus) {
    const parts = [nodeLabel(view.graph, focus.node)];
    path.forEach((step, i) => {
      const arrow =
        step.direction === 'producer'
          ? '←'
          : step.direction === 'consumer'
            ? '→'
            : step.direction === 'region'
              ? '⊞'
              : step.direction === 'anchor'
                ? '⋯ not connected ⋯'
                : step.direction === 'pin'
                  ? '⋯ pinned ⋯'
                  : step.direction === 'group'
                    ? '⋯ same location ⋯'
                    : '⋯ trace ⋯';
      parts.push(`${arrow} ${i === path.length - 1 ? 'here' : nodeLabel(view.graph, step.node)}`);
    });
    md.appendMarkdown(`Reached: \`${parts.join(' ')}\`\n\n`);
  }
  const loop = focus && loopLevels(view.graph, focus.node, target.node);
  if (loop) {
    md.appendMarkdown(
      `↻ On a loop through the focus: producer at level ${loop.producer}, consumer at level ${loop.consumer}\n\n`,
    );
  }
  appendMemory(md, view, target.node);
  if (target.node.kind === 'op') md.appendMarkdown(hiddenLocation(view, target.node.op));
  const applicable = applicableActions(view.graph, view.state, target);
  const links: string[] = [];
  if (applicable.collapseProducers)
    links.push(link('▲ Collapse', 'mlirPassLens.collapseProducers', at));
  else if (applicable.expandProducers)
    links.push(link('▲ Expand', 'mlirPassLens.expandProducers', at));
  if (applicable.collapseConsumers)
    links.push(link('▼ Collapse', 'mlirPassLens.collapseConsumers', at));
  else if (applicable.expandConsumers)
    links.push(link('▼ Expand', 'mlirPassLens.expandConsumers', at));
  if (applicable.notFocus) {
    links.push(link('Focus', 'mlirPassLens.focusHere', at));
    if (focus) links.push(link('Trace', 'mlirPassLens.traceToFocus', at));
    else links.push(link('Graph', 'mlirPassLens.openInGraph', at));
    links.push(link('Hide', 'mlirPassLens.hide', at));
  } else links.push(link('Graph', 'mlirPassLens.openInGraph', at));
  links.push(probeLink(view, target.node, at));
  const region = regionLink(view, target.node, at);
  if (region) links.push(region);
  md.appendMarkdown(links.join(' · '));
  if (!applicable.notFocus) appendLevels(md, view, target, at);
}

/** Probe, or Clear Probe on the probed node. */
function probeLink(view: NavView, node: Node, at: HoverPosition): string {
  const title = view.selection?.id === nodeKey(node) ? 'Clear Probe' : 'Probe';
  return link(title, 'mlirPassLens.toggleSelect', at);
}

/** `Open region (N ops)` or `Close region`, whichever applies to the node. */
function regionLink(view: NavView, node: Node, at: HoverPosition): string | undefined {
  const applicable = applicableActions(view.graph, view.state, {
    node,
    value: undefined,
    operand: undefined,
  });
  if (applicable.closeRegion) return link('Close region', 'mlirPassLens.closeRegion', at);
  if (node.kind !== 'op' || !applicable.openRegion) return undefined;
  const count = bodyOpCount(node.op);
  return link(`Open region (${count} op${count === 1 ? '' : 's'})`, 'mlirPassLens.openRegion', at);
}

/** The location of an op whose text the view hides; empty when it shows, or there is none. */
function hiddenLocation(view: NavView, op: Op): string {
  if (!view.hidesLocations) return '';
  const location = locations(view.graph).of(op.endLine);
  if (location === undefined) return '';
  const text =
    location.length > LOCATION_CHARS ? `${location.slice(0, LOCATION_CHARS)}…` : location;
  return `Location: \`${text.replaceAll('`', "'")}\`\n\n`;
}

/** A fused location can name hundreds of ops. */
const LOCATION_CHARS = 400;

/**
 * On the name of an op: the region link of a shown region op
 * (`linalg.generic`), and the location, if hidden, of one without results.
 * Neither has another name to hover.
 */
function opNameHover(
  view: NavView,
  line: number,
  column: number,
  at: HoverPosition,
): vscode.Hover | undefined {
  const op = opAtLine(view.graph, line);
  if (!op || op.startLine !== line) return undefined;
  const start = view.graph.structure.scanned.clean[line]?.indexOf(op.name) ?? -1;
  if (start < 0 || column < start || column > start + op.name.length) return undefined;
  const isShown = visibleNodes(view.graph, view.state).has(nodeKey({ kind: 'op', op }));
  const region =
    op.regions.length > 0 && isShown ? regionLink(view, { kind: 'op', op }, at) : undefined;
  const hasResult = view.graph.info[op.id]!.results.length > 0;
  const content = (hasResult ? '' : hiddenLocation(view, op)) + (region ?? '');
  if (content === '') return undefined;
  const md = new vscode.MarkdownString(content, true);
  md.isTrusted = { enabledCommands: COMMANDS };
  return new vscode.Hover(md, new vscode.Range(at.line, start, at.line, start + op.name.length));
}

/** On the focus: `▲ Levels: 1 · 3 · 5 · All · Custom…`, and the same for ▼, each way it has. */
function appendLevels(
  md: vscode.MarkdownString,
  view: NavView,
  target: Target,
  at: HoverPosition,
): void {
  const rows: [BadgeWay, string, boolean][] = [
    ['producers', '▲', producerPoints(view.graph, target.node).length > 0],
    ['consumers', '▼', consumerPoints(view.graph, target.node).length > 0],
  ];
  for (const [way, arrow, has] of rows) {
    if (!has) continue;
    const options: [string, Levels | 'custom'][] = [
      ['1', 1],
      ['3', 3],
      ['5', 5],
      ['All', 'all'],
      ['Custom…', 'custom'],
    ];
    const links = options.map(([title, levels]) => {
      const args: LevelsLink = { ...at, way, levels };
      return link(title, 'mlirPassLens.expandLevels', args);
    });
    md.appendMarkdown(`\n\n${arrow} Levels: ${links.join(' · ')}`);
  }
}

/** On a traced op: the breadcrumb `fv ◀ p1 ◀ … ▶ tv`, each step a link. */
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
