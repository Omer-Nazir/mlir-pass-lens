import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  canOpenRegion,
  closeRegion,
  collapseRegions,
  expandRegions,
  focusOfTarget,
  openRegion,
  pinNode,
  pinsAlone,
  targetAt,
  wholeGraph,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
/** What is at the start of the first line holding `text`. */
function at(text: string) {
  const { lines } = graph.structure.scanned;
  const line = lines.findIndex((l) => l.includes(text));
  return targetAt(graph, line, lines[line]!.search(/\S/))!;
}
const FUNC = 'func.func';
const R = '%r:2 = scf.for';
const IN = '%in = scf.for';
const W = '%w = scf.while';

const start = (text: string) => initialState(graph, focusOfTarget(graph, at(text)));
const open = (state: NavState) =>
  graphModel(graph, state)
    .nodes.filter((n) => n.region === 'open')
    .map((n) => n.label);
const shows = (state: NavState, text: string) =>
  visibleNodes(graph, state).has(nodeKey(at(text).node));
const ways = (state: NavState, text: string) =>
  graphModel(graph, state)
    .nodes.find((n) => n.id === nodeKey(at(text).node))
    ?.subRegions.sort();

const overview = wholeGraph(graph, initialState(graph, undefined));
const everything = expandRegions(graph, overview, 'all');

describe('the regions in an op', () => {
  it('all open, at any depth, with its own', () => {
    expect(open(everything)).toEqual([FUNC, R, IN, W]);
    expect(open(expandRegions(graph, overview, 'all', at(R).node))).toEqual([FUNC, R, IN]);
    expect(open(expandRegions(graph, overview, 'all', at(FUNC).node))).toEqual([FUNC, R, IN, W]);
  });

  it('all close, and its own stays open', () => {
    expect(open(collapseRegions(graph, everything, 'all', at(R).node))).toEqual([FUNC, R, W]);
    expect(open(collapseRegions(graph, everything, 'all', at(FUNC).node))).toEqual([FUNC]);
    expect(shows(collapseRegions(graph, everything, 'all', at(FUNC).node), '%out = ')).toBe(true);
  });

  it('stay closed when one around them opens again', () => {
    const closed = collapseRegions(graph, everything, 'all', at(FUNC).node);
    expect(open(openRegion(graph, closed, at(R)))).toEqual([FUNC, R]);
  });

  it('are offered only when something would change, and not without any in it', () => {
    expect(ways(everything, FUNC)).toEqual(['collapse', 'collapseAll']);
    expect(ways(overview, FUNC)).toEqual(['expand', 'expandAll']);
    expect(ways(openRegion(graph, overview, at(W)), FUNC)).toEqual(
      expect.arrayContaining(['collapse', 'expand']),
    );
    expect(ways(overview, R)).toEqual(['expand', 'expandAll']);
    // Only its own region: Open Region and Close Region do.
    expect(ways(overview, W)).toEqual([]);
    expect(ways(everything, IN)).toEqual([]);
    // A region open in a closed one isn't seen, so there is nothing to collapse.
    const shut = closeRegion(graph, everything, at(R));
    expect(ways(shut, R)).toEqual(['expand', 'expandAll']);
  });

  it('change nothing when there is nothing to change', () => {
    expect(expandRegions(graph, everything, 'all')).toBe(everything);
    expect(collapseRegions(graph, everything, 'all', at(IN).node)).toBe(everything);
  });

  it('close around the focus and pins, which stay, and can open again', () => {
    const focused = expandRegions(graph, wholeGraph(graph, start('%q = ')), 'all');
    const pinned = pinNode(graph, focused, at('%d = '));
    const closed = pinsAlone(graph, pinned, collapseRegions(graph, pinned, 'all', at(FUNC).node));
    expect(open(closed)).toEqual([FUNC]);
    expect([shows(closed, '%q = '), shows(closed, '%d = ')]).toEqual([true, true]);
    expect([shows(closed, '%s = '), shows(closed, '%c = ')]).toEqual([false, false]);
    expect(canOpenRegion(graph, closed, at(R).node)).toBe(true);
    expect(shows(openRegion(graph, closed, at(R)), '%s = ')).toBe(true);
  });
});

describe('the regions directly in an op', () => {
  it('open, with its own, and not those nested in them', () => {
    expect(open(expandRegions(graph, overview, 'one', at(FUNC).node))).toEqual([FUNC, R, W]);
    const closed = closeRegion(graph, overview, at(FUNC));
    expect(open(expandRegions(graph, closed, 'one', at(FUNC).node))).toEqual([FUNC, R, W]);
    // Once more has nothing left at that level.
    const once = expandRegions(graph, overview, 'one', at(FUNC).node);
    expect(expandRegions(graph, once, 'one', at(FUNC).node)).toBe(once);
    expect(ways(once, FUNC)).toEqual(expect.not.arrayContaining(['expand']));
    expect(ways(once, FUNC)).toContain('expandAll');
  });

  it('close, and those nested in them are as they were when they open again', () => {
    const closed = collapseRegions(graph, everything, 'one', at(FUNC).node);
    expect(open(closed)).toEqual([FUNC]);
    expect(shows(closed, '%m = ')).toBe(false);
    expect(open(openRegion(graph, closed, at(R)))).toEqual([FUNC, R, IN]);
    expect(open(collapseRegions(graph, everything, 'one', at(R).node))).toEqual([FUNC, R, W]);
  });

  it('are not offered to close when only a nested one is open', () => {
    // The focus keeps the inner loop shown in the closed outer one.
    const inner = openRegion(graph, wholeGraph(graph, start('%in = scf.for')), at(IN));
    const shut = closeRegion(graph, inner, at(R));
    expect(open(shut)).toEqual([FUNC, IN]);
    expect(ways(shut, FUNC)).toContain('collapseAll');
    expect(ways(shut, FUNC)).not.toContain('collapse');
  });
});

describe('all the regions of a graph without the op around it', () => {
  const both = openRegion(graph, openRegion(graph, start('%out = '), at(R)), at(W));

  it('close, and the focus stays between them', () => {
    expect(open(both)).toEqual([R, W]);
    const closed = collapseRegions(graph, both, 'all');
    expect(open(closed)).toEqual([]);
    expect([R, '%out = ', W].map((text) => shows(closed, text))).toEqual([true, true, true]);
    expect(shows(closed, FUNC)).toBe(false);
    expect(shows(closed, '%m = ')).toBe(false);
  });

  it('open, those in what is shown only', () => {
    expect(open(expandRegions(graph, start('%out = '), 'all'))).toEqual([R, IN, W]);
    expect(open(expandRegions(graph, start('%lim = '), 'all'))).toEqual([W]);
  });

  it('open and close one level, the outermost ops, leaving the nested ones', () => {
    const one = expandRegions(graph, start('%out = '), 'one');
    expect(open(one)).toEqual([R, W]);
    const all = expandRegions(graph, one, 'all');
    const closed = collapseRegions(graph, all, 'one');
    expect(open(closed)).toEqual([]);
    expect(open(expandRegions(graph, closed, 'one'))).toEqual([R, IN, W]);
    // In the whole graph, the function.
    expect(open(collapseRegions(graph, overview, 'one'))).toEqual([]);
    expect(expandRegions(graph, overview, 'one')).toBe(overview);
  });
});
