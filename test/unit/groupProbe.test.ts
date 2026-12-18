import { describe, expect, it } from 'vitest';
import { closedMembers, drawnAs } from '../../src/core/graph/groupShape';
import { viewSelection } from '../../src/core/graph/viewSelection';
import { expandRegions, focusHere, focusOfTarget, wholeGraph } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { emphasisOf } from '../../src/core/nav/emphasis';
import { groupOps, openGroup } from '../../src/core/nav/groupActions';
import { groupKey } from '../../src/core/nav/groups';
import { initialState, visibleNodes } from '../../src/core/nav/navState';
import { keptSelection, selectedNodes } from '../../src/core/nav/selectedNodes';
import { buildGraph } from '../../src/core/ssa/graph';
import type { Op } from '../../src/core/ssa/structure';
import { fixtureBytes } from './fixture';

const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));

function op(name: string): Op {
  return graph.structure.ops.find((o) =>
    graph.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
  )!;
}
const node = (o: Op): Node => ({ kind: 'op', op: o });
const id = (name: string) => nodeKey(node(op(name)));
const focusOn = (name: string, state = grouped) =>
  focusHere(
    graph,
    state,
    focusOfTarget(graph, { node: node(op(name)), value: undefined, operand: undefined }),
  );

/** The whole graph with the regions of `%r` open, and `%next`, `%s` grouped as `update`. */
const start = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');
const update = [op('%next'), op('%s')];
const key = groupKey(update);
const grouped = groupOps(graph, start, update, 'update');
const opened = openGroup(grouped, key);

describe('what the graph draws for a key', () => {
  it('is a closed group for itself and for its ops, and nothing for an open one', () => {
    const visible = visibleNodes(graph, grouped);
    expect(drawnAs(graph, grouped, visible, key)).toBe(key);
    expect(drawnAs(graph, grouped, visible, id('%next'))).toBe(key);
    expect(drawnAs(graph, grouped, visible, id('%m'))).toBe(id('%m'));
    const shown = visibleNodes(graph, opened);
    expect(drawnAs(graph, opened, shown, key)).toBeUndefined();
    expect(drawnAs(graph, opened, shown, id('%next'))).toBe(id('%next'));
  });

  it("gives a closed group's ops in source order, the first being the one to reveal", () => {
    const visible = visibleNodes(graph, grouped);
    expect(closedMembers(graph, grouped, visible, key).map(nodeKey)).toEqual([
      id('%next'),
      id('%s'),
    ]);
    expect(closedMembers(graph, opened, visibleNodes(graph, opened), key)).toEqual([]);
  });
});

describe('probing a closed group', () => {
  it('marks its ops as selected, and what leads into and out of it as its neighbours', () => {
    const marked = selectedNodes(graph, grouped, key);
    expect(marked.get(id('%next'))?.mark.role).toBe('selected');
    expect(marked.get(id('%s'))?.mark.role).toBe('selected');
    expect(marked.get(id('%in'))?.mark.role).toBe('producer');
    expect(marked.has(key)).toBe(false);
    const yieldKey = [...visibleNodes(graph, grouped).values()]
      .filter((n) => n.kind === 'op' && n.op.name === 'scf.yield')
      .map(nodeKey)
      .find((k) => marked.get(k)?.mark.role === 'consumer');
    expect(yieldKey).toBeDefined();
    // The op not in the group stays unmarked.
    expect(marked.has(id('%m'))).toBe(false);
  });

  it('colours the navigation view around it, not as if nothing were probed', () => {
    const emphasis = emphasisOf(graph, grouped, { id: key, direct: false })!;
    expect(emphasis.tintOf(node(op('%s'))).role).toBe('selected');
    expect(emphasis.tintOf(node(op('%in'))).role).toBe('producer');
    expect(emphasis.tintOf(node(op('%zero'))).dull).toBe(true);
  });

  it('is kept by the view, but is the focus when the focus is in it', () => {
    expect(viewSelection(graph, grouped, { id: key, direct: false })).toEqual({
      id: key,
      direct: false,
    });
    const focused = focusOn('%next');
    expect(viewSelection(graph, focused, { id: key, direct: false })).toBeUndefined();
    expect(viewSelection(graph, focused, { id: key, direct: true })).toEqual({
      id: key,
      direct: true,
    });
    expect(viewSelection(graph, focused, { id: id('%next'), direct: false })).toBeUndefined();
  });

  it('is dropped once the group opens, where it is no node', () => {
    expect(viewSelection(graph, opened, { id: key, direct: false })).toBeUndefined();
    expect(keptSelection(graph, grouped, opened, { id: key, direct: false })).toBeUndefined();
    expect(keptSelection(graph, grouped, grouped, { id: key, direct: false })).toEqual({
      id: key,
      direct: false,
    });
  });
});
