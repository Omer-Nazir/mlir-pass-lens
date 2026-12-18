import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  expandProducers,
  expandRegions,
  focusHere,
  focusOfTarget,
  focusOnly,
  nodeOnly,
  pinNode,
  producersAndConsumersOnly,
  targetAt,
  traceOptions,
  wholeGraph,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { History } from '../../src/core/nav/history';
import { initialState, type NavState, sameState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const load = (file: string): SsaGraph =>
  buildGraph(new TextDecoder().decode(fixtureBytes(`nav/${file}`)));
const loop = load('loop.mlir');
const chain = load('chain.mlir');

/** What is at the start of the first line holding `text`. */
function at(graph: SsaGraph, text: string) {
  const line = graph.structure.scanned.lines.findIndex((l) => l.includes(text));
  return targetAt(graph, line, graph.structure.scanned.lines[line]!.search(/\S/))!;
}
const focusOn = (graph: SsaGraph, text: string): NavState =>
  initialState(graph, focusOfTarget(graph, at(graph, text)));
/** The labels of the shown nodes, in text order. */
const shown = (graph: SsaGraph, state: NavState): string[] =>
  graphModel(graph, state).nodes.map((n) => n.label);
const roles = (graph: SsaGraph, state: NavState): Map<string, string> =>
  new Map(graphModel(graph, state).nodes.map((n) => [n.label, n.tint.role]));
const openRegions = (graph: SsaGraph, state: NavState): string[] =>
  graphModel(graph, state)
    .nodes.filter((n) => n.region === 'open')
    .map((n) => n.label);

/** Applies a change the way a view does: recorded only when it changes something. */
function steps(start: NavState, change: (state: NavState) => NavState) {
  const history = new History<NavState>();
  const next = change(start);
  if (!sameState(next, start)) history.record(start, undefined);
  let undone = 0;
  while (history.undo(next, undefined)) undone++;
  return undone;
}

const ARGUMENTS = ['%init', '%x', '%lb', '%ub', '%step'];

describe('Show Only Producers and Consumers', () => {
  it('narrows the whole graph to the focus, its producers and its consumers', () => {
    const whole = wholeGraph(loop, focusOn(loop, '%out = '));
    expect(shown(loop, whole)).toContain('%lim = arith.constant');
    const only = producersAndConsumersOnly(loop, whole);
    expect(only.whole).toBe(false);
    expect(shown(loop, only)).toEqual([
      ...ARGUMENTS,
      '%zero = arith.constant',
      '%r:2 = scf.for',
      '%out = arith.addf',
      '%w = scf.while',
      '%res = arith.negf',
      'func.return',
    ]);
    // The function's region closes: what is in it shows in its box.
    expect(openRegions(loop, only)).toEqual([]);
    expect(graphModel(loop, only).boxes.map((b) => b.label)).toEqual(['func.func']);
  });

  it('keeps the roles, and the focus can collapse and expand both ways again', () => {
    const whole = wholeGraph(loop, focusOn(loop, '%out = '));
    const only = producersAndConsumersOnly(loop, whole);
    const before = roles(loop, whole);
    for (const [label, role] of roles(loop, only)) expect(before.get(label)).toBe(role);
    const focus = graphModel(loop, only).nodes.find((n) => n.focus);
    expect(focus?.expanded).toEqual(['producers', 'consumers']);
  });

  it('keeps loop nodes', () => {
    const only = producersAndConsumersOnly(loop, wholeGraph(loop, focusOn(loop, '%next = ')));
    expect(roles(loop, only).get('%m = arith.mulf')).toBe('loop');
    expect(shown(loop, only)).toEqual([
      ...ARGUMENTS,
      '%zero = arith.constant',
      '%r:2 = scf.for',
      '%acc',
      '%sum',
      '%m = arith.mulf',
      '%in = scf.for',
      '%next = arith.addf',
      '%s = arith.addf',
      'scf.yield',
      '%out = arith.addf',
      '%w = scf.while',
      '%res = arith.negf',
      'func.return',
    ]);
  });

  it('keeps a region open while it shows the data path through it', () => {
    const all = expandRegions(loop, wholeGraph(loop, focusOn(loop, '%out = ')), 'all');
    const only = producersAndConsumersOnly(loop, all);
    expect(openRegions(loop, only)).toEqual(['%r:2 = scf.for', '%in = scf.for', '%w = scf.while']);
    // An open region shows all of its body, also its induction variables.
    expect(shown(loop, only)).toEqual(
      shown(loop, all).filter(
        (label) => label !== 'func.func' && label !== '%lim = arith.constant',
      ),
    );
    expect(shown(loop, only)).toContain('%i');
  });

  it('closes a region whose kept nodes show without it', () => {
    const all = expandRegions(loop, wholeGraph(loop, focusOn(loop, '%next = ')), 'all');
    const only = producersAndConsumersOnly(loop, all);
    expect(openRegions(loop, only)).toEqual(['%in = scf.for', '%w = scf.while']);
    expect(shown(loop, only)).not.toContain('%i');
    expect(shown(loop, only)).toContain('%acc');
  });

  it('drops related nodes an expansion showed', () => {
    const start = focusOn(loop, '%out = ');
    const expanded = expandProducers(loop, start, at(loop, '%w = scf.while'));
    expect(roles(loop, expanded).get('%lim = arith.constant')).toBe('related');
    // `%x`, used in the loop too, is a producer of the focus.
    expect(roles(loop, expanded).get('%x')).toBe('producer');
    const only = producersAndConsumersOnly(loop, expanded);
    expect(shown(loop, only)).toEqual([
      '%x',
      '%r:2 = scf.for',
      '%out = arith.addf',
      '%w = scf.while',
    ]);
  });

  it('keeps pinned nodes', () => {
    const whole = wholeGraph(loop, focusOn(loop, '%out = '));
    const pinned = pinNode(loop, whole, at(loop, '%lim = '));
    const only = producersAndConsumersOnly(loop, pinned);
    expect(shown(loop, only)).toContain('%lim = arith.constant');
    expect(shown(loop, only)).not.toContain('func.func');
    expect(only.pinned.size).toBe(1);
  });

  it('keeps a trace only while all of it is kept', () => {
    const start = wholeGraph(chain, focusOn(chain, '%1 = '));
    const option = traceOptions(chain, start, at(chain, '%3 = ').node, false);
    expect(option.kind).toBe('directed');
    if (option.kind !== 'directed') return;
    expect(producersAndConsumersOnly(chain, option.state).trace).toBe(option.state.trace);
  });

  it('does nothing without a focus', () => {
    const whole = wholeGraph(loop, initialState(loop, undefined));
    expect(producersAndConsumersOnly(loop, whole)).toBe(whole);
    expect(steps(whole, (s) => producersAndConsumersOnly(loop, s))).toBe(0);
  });

  it('does nothing when there is nothing to drop', () => {
    const start = focusOn(chain, '%1 = ');
    expect(producersAndConsumersOnly(chain, start)).toBe(start);
    const once = producersAndConsumersOnly(chain, wholeGraph(chain, start));
    expect(producersAndConsumersOnly(chain, once)).toBe(once);
  });

  it('is one undo step', () => {
    const whole = wholeGraph(chain, focusOn(chain, '%1 = '));
    expect(shown(chain, producersAndConsumersOnly(chain, whole))).toEqual([
      '%arg0',
      '%0 = arith.addf',
      '%c = arith.constant',
      '%1 = arith.mulf',
      '%2 = arith.subf',
      '%3 = arith.negf',
      'memref.store',
      'func.return',
    ]);
    expect(steps(whole, (s) => producersAndConsumersOnly(chain, s))).toBe(1);
  });
});

describe('Show Only This Node', () => {
  it('makes the node the focus and shows only it', () => {
    const whole = wholeGraph(loop, focusOn(loop, '%out = '));
    const only = nodeOnly(loop, whole, at(loop, '%lim = '));
    expect(only.focus && nodeKey(only.focus.node)).toBe(nodeKey(at(loop, '%lim = ').node));
    expect(shown(loop, only)).toEqual(['%lim = arith.constant']);
    expect(only.whole).toBe(false);
    // Its arrows bring its neighbours back.
    expect(graphModel(loop, only).nodes[0]?.ways).toEqual(['consumers']);
    expect(steps(whole, (s) => nodeOnly(loop, s, at(loop, '%lim = ')))).toBe(1);
  });

  it('is Show Only Focus on the focus', () => {
    const whole = wholeGraph(loop, focusOn(loop, '%out = '));
    const only = nodeOnly(loop, whole, at(loop, '%out = '));
    expect(only).toEqual(focusOnly(whole));
    expect(shown(loop, only)).toEqual(['%out = arith.addf']);
  });

  it('keeps pins', () => {
    const start = focusOn(loop, '%out = ');
    const pinned = pinNode(loop, start, at(loop, '%w = '));
    const only = nodeOnly(loop, pinned, at(loop, '%r:2 = '));
    expect(shown(loop, only)).toEqual(['%r:2 = scf.for', '%w = scf.while']);
    expect([...visibleNodes(loop, only).keys()]).toContain(nodeKey(at(loop, '%w = ').node));
  });

  it('does the same as Focus Here and then Show Only Focus', () => {
    const start = expandRegions(loop, wholeGraph(loop, focusOn(loop, '%out = ')), 'all');
    const target = at(loop, '%q = ');
    expect(nodeOnly(loop, start, target)).toEqual(
      focusOnly(focusHere(loop, start, focusOfTarget(loop, target))),
    );
    expect(shown(loop, nodeOnly(loop, start, target))).toEqual(['%q = arith.addf']);
  });
});
