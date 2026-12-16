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
  graphModel(graph, state).nodes.find((n) => n.id === nodeKey(at(text).node))?.subRegions;

const overview = wholeGraph(graph, initialState(graph, undefined));
const everything = expandRegions(graph, overview);

describe('the regions in an op', () => {
  it('all open, at any depth, with its own', () => {
    expect(open(everything)).toEqual([FUNC, R, IN, W]);
    expect(open(expandRegions(graph, overview, at(R).node))).toEqual([FUNC, R, IN]);
    expect(open(expandRegions(graph, overview, at(FUNC).node))).toEqual([FUNC, R, IN, W]);
  });

  it('all close, and its own stays open', () => {
    expect(open(collapseRegions(graph, everything, at(R).node))).toEqual([FUNC, R, W]);
    expect(open(collapseRegions(graph, everything, at(FUNC).node))).toEqual([FUNC]);
    expect(shows(collapseRegions(graph, everything, at(FUNC).node), '%out = ')).toBe(true);
  });

  it('stay closed when one around them opens again', () => {
    const closed = collapseRegions(graph, everything, at(FUNC).node);
    expect(open(openRegion(graph, closed, at(R)))).toEqual([FUNC, R]);
  });

  it('are offered only when something would change, and not without any in it', () => {
    expect(ways(everything, FUNC)).toEqual(['collapse']);
    expect(ways(overview, FUNC)).toEqual(['expand']);
    expect(ways(openRegion(graph, overview, at(W)), FUNC)).toEqual(
      expect.arrayContaining(['collapse', 'expand']),
    );
    expect(ways(overview, R)).toEqual(['expand']);
    // Only its own region: Open Region and Close Region do.
    expect(ways(overview, W)).toEqual([]);
    expect(ways(everything, IN)).toEqual([]);
    // A region open in a closed one isn't seen, so there is nothing to collapse.
    const shut = closeRegion(graph, everything, at(R));
    expect(ways(shut, R)).toEqual(['expand']);
  });

  it('change nothing when there is nothing to change', () => {
    expect(expandRegions(graph, everything)).toBe(everything);
    expect(collapseRegions(graph, everything, at(IN).node)).toBe(everything);
  });

  it('close around the focus and pins, which stay, and can open again', () => {
    const focused = expandRegions(graph, wholeGraph(graph, start('%q = ')));
    const pinned = pinNode(graph, focused, at('%d = '));
    const closed = pinsAlone(graph, pinned, collapseRegions(graph, pinned, at(FUNC).node));
    expect(open(closed)).toEqual([FUNC]);
    expect([shows(closed, '%q = '), shows(closed, '%d = ')]).toEqual([true, true]);
    expect([shows(closed, '%s = '), shows(closed, '%c = ')]).toEqual([false, false]);
    expect(canOpenRegion(graph, closed, at(R).node)).toBe(true);
    expect(shows(openRegion(graph, closed, at(R)), '%s = ')).toBe(true);
  });
});

describe('all the regions of a graph without the op around it', () => {
  const both = openRegion(graph, openRegion(graph, start('%out = '), at(R)), at(W));

  it('close, and the focus stays between them', () => {
    expect(open(both)).toEqual([R, W]);
    const closed = collapseRegions(graph, both);
    expect(open(closed)).toEqual([]);
    expect([R, '%out = ', W].map((text) => shows(closed, text))).toEqual([true, true, true]);
    expect(shows(closed, FUNC)).toBe(false);
    expect(shows(closed, '%m = ')).toBe(false);
  });

  it('open, those in what is shown only', () => {
    expect(open(expandRegions(graph, start('%out = ')))).toEqual([R, IN, W]);
    expect(open(expandRegions(graph, start('%lim = ')))).toEqual([W]);
  });
});
