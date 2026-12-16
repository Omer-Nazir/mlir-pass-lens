import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  canOpenRegion,
  closeRegion,
  focusHere,
  focusOfTarget,
  focusOnly,
  hideNode,
  openRegion,
  pinNode,
  pinsAlone,
  resetView,
  targetAt,
  unfocus,
  wholeGraph,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { lineStyles } from '../../src/core/nav/lineStyles';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { opsWithBody } from '../../src/core/nav/regions';
import { rebaseState } from '../../src/core/nav/rebase';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const TEXT = new TextDecoder().decode(fixtureBytes('nav/loop.mlir'));
const graph = buildGraph(TEXT);
const none = initialState(graph, undefined);
const whole = wholeGraph(graph, none);
const LINES = TEXT.split('\n');

/** What is at the start of the first line holding `text`. */
function at(text: string, from: SsaGraph = graph) {
  const line = from.structure.scanned.lines.findIndex((l) => l.includes(text));
  return targetAt(from, line, from.structure.scanned.lines[line]!.search(/\S/))!;
}
const shows = (state: NavState, text: string, on: SsaGraph = graph) =>
  visibleNodes(on, state).has(nodeKey(at(text, on).node));
const labels = (state: NavState, on: SsaGraph = graph) =>
  graphModel(on, state).nodes.map((n) => n.label);

/** The same view with every region open. */
const openAll = (state: NavState, on: SsaGraph = graph): NavState => ({
  ...state,
  opened: new Map(opsWithBody(on).map((op) => [nodeKey({ kind: 'op', op }), op])),
});
const all = openAll(whole);
/** The region ops whose regions are open. */
const open = (state: NavState, on: SsaGraph = graph) =>
  graphModel(on, state)
    .nodes.filter((n) => n.region === 'open')
    .map((n) => n.label);
const overview = (text: string) => {
  const on = buildGraph(text);
  return open(wholeGraph(on, initialState(on, undefined)), on);
};

describe('the whole graph, without a focus', () => {
  it('opens the function and nothing in it', () => {
    expect(open(whole)).toEqual(['func.func']);
    expect(shows(whole, '%out = ')).toBe(true);
    expect(shows(whole, '%m = ')).toBe(false);
    expect(graphModel(graph, whole).nodes.every((n) => !n.focus && n.tint.role === 'plain')).toBe(
      true,
    );
  });

  it('opens what is around functions of any dialect, and the top-level ops when there are none', () => {
    const loop = ['scf.for %i = %a to %b step %c {', '"x.use"(%i) : (index) -> ()', '}'];
    const nested = [
      'hal.executable private @ex {',
      'builtin.module {',
      ...['util.func @f(%a: index, %b: index, %c: index) {', ...loop, 'util.return', '}'],
      ...['llvm.func @g(%d: index) {', 'llvm.return', '}'],
      '}',
      '}',
    ];
    const names = ['hal.executable', 'builtin.module', 'util.func', 'llvm.func'];
    expect(overview(nested.join('\n'))).toEqual(names);
    const initializer = ['util.initializer {', 'util.return', '}'];
    expect(overview(['module {', ...initializer, '}'].join('\n'))).toEqual(['builtin.module']);
  });

  it('has every op and block argument once all regions are open, each in its region op', () => {
    const { nodes } = graphModel(graph, all);
    const args = [...graph.blockArguments.values()].flat().length;
    expect(nodes).toHaveLength(graph.structure.ops.length + args);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const parentOf = (label: string) =>
      byId.get(nodes.find((n) => n.label.startsWith(label))!.parent ?? '')?.label;
    expect(parentOf('func.func')).toBeUndefined();
    expect(parentOf('%out')).toBe('func.func');
    expect(parentOf('%q')).toBe('%in = scf.for');
  });

  it('offers nothing to expand: what an op is joined to is shown or in a closed region', () => {
    expect(graphModel(graph, whole).nodes.flatMap((n) => n.ways)).toEqual([]);
  });

  it('marks and dims nothing in the text view', () => {
    const { lines, rendered } = layoutView(graph, whole);
    const styles = lineStyles(graph, whole, lines, rendered);
    expect([styles.roleLines.size, styles.badges.size, styles.context.size]).toEqual([0, 0, 0]);
    expect(styles.useSites).toEqual([]);
  });

  it('closes and opens regions, and hides ops', () => {
    const inner = at('%in = scf.for');
    const closed = closeRegion(graph, all, inner);
    expect(shows(closed, '%q = ')).toBe(false);
    expect(shows(closed, '%in = scf.for')).toBe(true);
    expect(canOpenRegion(graph, closed, inner.node)).toBe(true);
    expect(labels(openRegion(graph, closed, inner))).toEqual(labels(all));
    // An op goes with what is in it.
    const hidden = hideNode(graph, all, inner);
    expect(shows(hidden, '%q = ')).toBe(false);
    expect(shows(hidden, '%next = ')).toBe(true);
    expect(labels(resetView(graph, hidden))).toEqual(labels(whole));
  });

  it('stays whole, in the same order, when an op gets the focus, also after Unfocus', () => {
    for (const state of [whole, all]) {
      const focused = focusHere(graph, state, focusOfTarget(graph, at('%out = ')));
      expect(labels(focused)).toEqual(labels(state));
      const again = focusHere(graph, unfocus(graph, focused), focusOfTarget(graph, at('%lim = ')));
      expect(labels(again)).toEqual(labels(state));
      expect(again.focus?.value?.name).toBe('%lim');
    }
  });

  it('stays whole when an op in a closed region gets the focus, which opens around it', () => {
    const focus = focusOfTarget(graph, at('%q = '));
    const hidden = hideNode(graph, whole, at('%r:2 = scf.for'));
    for (const state of [whole, hidden]) {
      const focused = focusHere(graph, state, focus);
      expect(open(focused)).toEqual(['func.func', '%r:2 = scf.for', '%in = scf.for']);
      expect(labels(focused)).toEqual(expect.arrayContaining(labels(whole)));
      expect(focused.whole).toBe(true);
    }
  });

  it('keeps closed regions and hidden ops when an op gets the focus', () => {
    const inner = at('%in = scf.for');
    for (const state of [closeRegion(graph, all, inner), hideNode(graph, all, inner)])
      expect(labels(focusHere(graph, state, focusOfTarget(graph, at('%next = '))))).toEqual(
        labels(state),
      );
  });

  it('takes in the ops a source edit adds, with a new function open, and keeps the rest', () => {
    const closed = closeRegion(graph, all, at('%in = scf.for'));
    const added = [
      'func.func @g(%k: f32) -> f32 {',
      '  %added = arith.negf %k : f32',
      '  return %added : f32',
      '}',
    ];
    const edited = buildGraph([...LINES, ...added].join('\n'));
    for (const state of [
      rebaseState(graph, edited, closed)!,
      loadState(edited, JSON.parse(JSON.stringify(saveState(graph, closed))))!,
    ]) {
      expect(shows(state, '%added = ', edited)).toBe(true);
      expect(shows(state, '%next = ', edited)).toBe(true);
      expect(shows(state, '%q = ', edited)).toBe(false);
    }
    // One closed by hand stays closed.
    const shut = rebaseState(graph, edited, closeRegion(graph, whole, at('func.func')))!;
    expect(shows(shut, '%out = ', edited)).toBe(false);
    expect(shows(shut, '%added = ', edited)).toBe(true);
  });

  it('is saved by its open or its closed regions, whichever are fewer', () => {
    expect(saveState(graph, all)).toMatchObject({ closed: [] });
    expect(saveState(graph, all).opened).toBeUndefined();
    expect(saveState(graph, whole).opened).toHaveLength(1);
  });
});

describe('the whole graph around a focus', () => {
  const focus = focusOfTarget(graph, at('%out = '));
  const around = wholeGraph(graph, initialState(graph, focus));

  it('goes but for the focus and pins with Show Only Focus, and the focus expands again', () => {
    const only = focusOnly(around);
    expect(labels(only)).toEqual(['%out = arith.addf']);
    expect(graphModel(graph, only).nodes[0]?.ways).toEqual(['producers', 'consumers']);
    const pinned = focusOnly(pinNode(graph, openAll(around), at('%q = ')));
    expect(labels(pinned)).toHaveLength(2);
    expect(shows(pinned, '%q = ')).toBe(true);
    // A region op in focus closes.
    const loop = focusHere(graph, whole, focusOfTarget(graph, at('%in = scf.for')));
    expect(labels(focusOnly(loop))).toHaveLength(1);
    expect(focusOnly(whole)).toBe(whole);
  });

  it('opens only what is around the ops already shown', () => {
    expect(open(around)).toEqual(['func.func']);
    const inLoop = initialState(graph, focusOfTarget(graph, at('%m = ')));
    expect(open(wholeGraph(graph, inLoop))).toEqual(['func.func', '%r:2 = scf.for']);
    // Open regions stay open, and what Hide took comes back.
    const withWhile = openRegion(graph, initialState(graph, focus), at('%w = scf.while'));
    const hidden = hideNode(graph, withWhile, at('%d = '));
    expect(open(wholeGraph(graph, hidden))).toEqual(['func.func', '%w = scf.while']);
    expect(shows(wholeGraph(graph, hidden), '%d = ')).toBe(true);
  });

  it('opens around an op in a loop that only a pin keeps', () => {
    const inLoop = initialState(graph, focusOfTarget(graph, at('%q = ')));
    const pinned = pinNode(graph, inLoop, at('%q = '));
    const away = pinsAlone(
      graph,
      pinned,
      focusHere(graph, pinned, focusOfTarget(graph, at('%lim = '))),
    );
    expect(open(wholeGraph(graph, focusOnly(away)))).toEqual([
      'func.func',
      '%r:2 = scf.for',
      '%in = scf.for',
    ]);
  });

  it('opens the function rather than show one closed box', () => {
    const onFunction = initialState(graph, focusOfTarget(graph, at('func.func')));
    expect(open(wholeGraph(graph, onFunction))).toEqual(['func.func']);
    expect(open(wholeGraph(graph, closeRegion(graph, whole, at('func.func'))))).toEqual([
      'func.func',
    ]);
  });

  it('shows everything with the focus and its roles', () => {
    expect(labels(around)).toEqual(labels(whole));
    const { nodes } = graphModel(graph, around);
    expect(nodes.find((n) => n.focus)?.label).toBe('%out = arith.addf');
    expect(nodes.find((n) => n.label.startsWith('%r:2'))?.tint).toMatchObject({
      role: 'producer',
      level: 1,
    });
  });

  it('goes back to the focus alone on Reset View', () => {
    expect(labels(resetView(graph, around))).toEqual(labels(initialState(graph, focus)));
  });
});
