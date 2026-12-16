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
  resetView,
  targetAt,
  unfocus,
  wholeGraph,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { lineStyles } from '../../src/core/nav/lineStyles';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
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

describe('the whole graph, without a focus', () => {
  it('has every op and block argument, each in the box of its region op', () => {
    const { nodes } = graphModel(graph, whole);
    const args = [...graph.blockArguments.values()].flat().length;
    expect(nodes).toHaveLength(graph.structure.ops.length + args);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const parentOf = (label: string) =>
      byId.get(nodes.find((n) => n.label.startsWith(label))!.parent ?? '')?.label;
    expect(parentOf('func.func')).toBeUndefined();
    expect(parentOf('%out')).toBe('func.func');
    expect(parentOf('%q')).toBe('%in = scf.for');
    expect(nodes.every((n) => !n.focus && n.tint.role === 'plain')).toBe(true);
  });

  it('offers nothing to expand, as everything is shown', () => {
    expect(graphModel(graph, whole).nodes.flatMap((n) => n.ways)).toEqual([]);
  });

  it('marks and dims nothing in the text view, and shows every op', () => {
    const { lines, rendered } = layoutView(graph, whole);
    // Only the empty line at the end of the file is left out.
    expect(rendered.gaps).toEqual([{ line: LINES.length - 1, end: LINES.length }]);
    const styles = lineStyles(graph, whole, lines, rendered);
    expect([styles.roleLines.size, styles.badges.size, styles.context.size]).toEqual([0, 0, 0]);
  });

  it('closes and opens regions, and hides ops', () => {
    const inner = at('%in = scf.for');
    const closed = closeRegion(graph, whole, inner);
    expect(shows(closed, '%q = ')).toBe(false);
    expect(shows(closed, '%in = scf.for')).toBe(true);
    expect(canOpenRegion(closed, inner.node)).toBe(true);
    expect(labels(openRegion(closed, inner))).toEqual(labels(whole));
    // An op goes with what is in it.
    const hidden = hideNode(graph, whole, inner);
    expect(shows(hidden, '%q = ')).toBe(false);
    expect(shows(hidden, '%next = ')).toBe(true);
    expect(labels(resetView(graph, hidden))).toEqual(labels(whole));
  });

  it('stays whole, in the same order, when an op gets the focus, also after Unfocus', () => {
    const focused = focusHere(graph, whole, focusOfTarget(graph, at('%out = ')));
    expect(labels(focused)).toEqual(labels(whole));
    const again = focusHere(graph, unfocus(graph, focused), focusOfTarget(graph, at('%q = ')));
    expect(labels(again)).toEqual(labels(whole));
    expect(again.focus?.value?.name).toBe('%q');
  });

  it('keeps closed regions and hidden ops when an op gets the focus', () => {
    const inner = at('%in = scf.for');
    for (const state of [closeRegion(graph, whole, inner), hideNode(graph, whole, inner)])
      expect(labels(focusHere(graph, state, focusOfTarget(graph, at('%next = '))))).toEqual(
        labels(state),
      );
  });

  it('takes in the ops a source edit adds, and keeps closed regions closed', () => {
    const closed = closeRegion(graph, whole, at('%in = scf.for'));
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
  });

  it('is saved by its closed regions, which are few', () => {
    expect(saveState(graph, whole)).toMatchObject({ closed: [] });
    expect(saveState(graph, whole).opened).toBeUndefined();
  });
});

describe('the whole graph around a focus', () => {
  const focus = focusOfTarget(graph, at('%out = '));
  const around = wholeGraph(graph, initialState(graph, focus));

  it('goes but for the focus and pins with Show Only Focus, and the focus expands again', () => {
    const only = focusOnly(around);
    expect(labels(only)).toEqual(['%out = arith.addf']);
    expect(graphModel(graph, only).nodes[0]?.ways).toEqual(['producers', 'consumers']);
    const pinned = focusOnly(pinNode(graph, around, at('%q = ')));
    expect(labels(pinned)).toHaveLength(2);
    expect(shows(pinned, '%q = ')).toBe(true);
    // A region op in focus closes.
    const loop = focusHere(graph, whole, focusOfTarget(graph, at('%in = scf.for')));
    expect(labels(focusOnly(loop))).toHaveLength(1);
    expect(focusOnly(whole)).toBe(whole);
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
