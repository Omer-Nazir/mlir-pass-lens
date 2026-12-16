import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  closeRegion,
  expandLevels,
  expandProducers,
  focusHere,
  focusOfTarget,
  hideNode,
  openRegion,
  pinNode,
  pinsAlone,
  resetView,
  showLevels,
  type Target,
  toggleWay,
  unfocus,
  unpinAll,
  unpinNode,
  wholeGraph,
} from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeLabel } from '../../src/core/nav/dataflow';
import {
  initialState,
  type NavState,
  reachedPath,
  sameState,
  visibleNodes,
} from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const target = (node: Node): Target => ({ node, value: undefined, operand: undefined });

/** Ops and states of one graph, by the names of the ops' results. */
function on(text: string) {
  const graph = buildGraph(text);
  const op = (name: string): Node & { kind: 'op' } => ({
    kind: 'op',
    op: graph.structure.ops.find((o) =>
      graph.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
    )!,
  });
  return {
    graph,
    op,
    start: (name: string) => initialState(graph, focusOfTarget(graph, target(op(name)))),
    refocus: (state: NavState, name: string) =>
      pinsAlone(graph, state, focusHere(graph, state, focusOfTarget(graph, target(op(name))))),
    pin: (state: NavState, name: string) => pinNode(graph, state, target(op(name))),
    shown: (state: NavState) =>
      [...visibleNodes(graph, state).values()].map((n) => nodeLabel(graph, n)),
    has: (state: NavState, name: string) => visibleNodes(graph, state).has(nodeKey(op(name))),
  };
}

const chain = on(
  [
    'func.func @f(%a: f32) -> f32 {',
    '  %0 = arith.negf %a : f32',
    '  %1 = arith.negf %0 : f32',
    '  %2 = arith.negf %1 : f32',
    '  %3 = arith.negf %2 : f32',
    '  %4 = arith.negf %3 : f32',
    '  %far = arith.constant 1.0 : f32',
    '  return %4 : f32',
    '}',
  ].join('\n'),
);
const loop = on(fixtureBytes('nav/loop.mlir').toString());

describe('a pinned op', () => {
  const { graph, op, start, refocus, pin, has, shown } = chain;
  // %2 in focus, all its producers and consumers shown.
  const all = (['producers', 'consumers'] as const).reduce(
    (state, way) => expandLevels(graph, state, op('%2'), way, 'all'),
    start('%2'),
  );

  it('stays, alone, when the focus’s producers or consumers collapse', () => {
    const pinned = pin(all, '%1');
    const after = toggleWay(graph, pinned, op('%2'), 'producers');
    const alone = pinsAlone(graph, pinned, after);
    expect(has(alone, '%1')).toBe(true);
    // What it showed goes, as it would have without the pin.
    expect(has(alone, '%0')).toBe(false);
    expect(has(alone, '%4')).toBe(true);
    // Its own arrow still works, and what it shows stays through the next change.
    const expanded = expandProducers(graph, alone, target(op('%1')));
    expect(has(expanded, '%0')).toBe(true);
    const next = toggleWay(graph, expanded, op('%2'), 'consumers');
    expect(has(pinsAlone(graph, expanded, next), '%0')).toBe(true);
  });

  it('stays when fewer levels are chosen', () => {
    const pinned = pin(all, '%4');
    const near = showLevels(graph, pinned, op('%2'), 'consumers', 1);
    const after = pinsAlone(graph, pinned, near);
    expect([has(after, '%3'), has(after, '%4')]).toEqual([true, true]);
    expect(has(showLevels(graph, all, op('%2'), 'consumers', 1), '%4')).toBe(false);
  });

  it('stays when the focus moves to an op that is not shown', () => {
    const after = refocus(pin(start('%2'), '%2'), '%far');
    expect(shown(after).sort()).toEqual(['%2', '%far']);
    expect(shown(refocus(start('%2'), '%far'))).toEqual(['%far']);
  });

  it('goes when it is unpinned, hidden or the view is reset', () => {
    const pinned = refocus(pin(start('%2'), '%2'), '%far');
    expect(has(unpinNode(pinned, target(op('%2'))), '%2')).toBe(false);
    expect(has(unpinAll(pinned), '%2')).toBe(false);
    expect(has(resetView(graph, pinned), '%2')).toBe(false);
    const hidden = hideNode(pinned, target(op('%2')));
    expect(has(hidden, '%2')).toBe(false);
    expect(hidden.pinned.size).toBe(0);
  });

  it('is marked in the graph, and said to be pinned where nothing else shows it', () => {
    const pinned = refocus(pin(start('%2'), '%2'), '%far');
    expect(graphModel(graph, pinned).nodes.map((n) => n.pinned)).toEqual([true, false]);
    expect(reachedPath(graph, pinned, op('%2')).map((s) => s.direction)).toEqual(['pin']);
  });

  it('must be shown to be pinned, and is a change of the view', () => {
    const state = start('%2');
    expect(pin(state, '%far')).toBe(state);
    expect(sameState(pin(state, '%1'), state)).toBe(false);
    expect(pin(pin(state, '%1'), '%1').pinned.size).toBe(1);
  });

  it('is kept over a window reload and a source edit', () => {
    const pinned = pin(start('%2'), '%1');
    const saved = JSON.parse(JSON.stringify(saveState(graph, pinned)));
    expect(sameState(loadState(graph, saved)!, pinned)).toBe(true);
    const lines = graph.structure.scanned.lines;
    const edited = buildGraph(['// edited', ...lines].join('\n'));
    expect(rebaseState(graph, edited, pinned)?.pinned.size).toBe(1);
    // A view saved before there were pins.
    expect(loadState(graph, { ...saved, pinned: undefined })?.pinned.size).toBe(0);
  });
});

describe('an op pinned in a region', () => {
  const { graph, op, start, pin, has } = loop;
  const outer = target(op('%r'));

  it('stays in its box when the region closes, also in the whole graph', () => {
    const opened = openRegion(start('%out'), outer);
    for (const open of [opened, unfocus(graph, opened)]) {
      const pinned = pin(open, '%next');
      const closed = pinsAlone(graph, pinned, closeRegion(graph, pinned, outer));
      expect([has(closed, '%next'), has(closed, '%s'), has(closed, '%m')]).toEqual([
        true,
        false,
        false,
      ]);
      const { nodes } = graphModel(graph, closed);
      const box = nodes.find((n) => n.id === nodeKey(op('%r')))!;
      expect(box.region).toBe('closed');
      expect(nodes.find((n) => n.id === nodeKey(op('%next')))?.parent).toBe(box.id);
    }
  });

  it('closes its own region when only the pin keeps it', () => {
    let state = openRegion(start('%out'), outer);
    state = openRegion(pin(state, '%in'), target(op('%in')));
    expect(has(state, '%q')).toBe(true);
    const closed = pinsAlone(graph, state, closeRegion(graph, state, outer));
    expect([has(closed, '%in'), has(closed, '%q')]).toEqual([true, false]);
  });
});

describe('Unfocus', () => {
  const { graph, start, pin, refocus, has } = loop;

  it('shows all of the IR with no focus, and keeps the pins for the next one', () => {
    const none = unfocus(graph, pin(start('%out'), '%out'));
    expect(none.focus).toBeUndefined();
    const unpinned = unpinAll(none);
    expect(sameState(unpinned, wholeGraph(graph, initialState(graph, undefined)))).toBe(true);
    const next = refocus(none, '%q');
    expect([has(next, '%q'), has(next, '%out'), has(next, '%res')]).toEqual([true, true, false]);
  });

  it('does nothing without a focus', () => {
    const none = initialState(graph, undefined);
    expect(unfocus(graph, none)).toBe(none);
  });
});
