import { describe, expect, it } from 'vitest';
import {
  expandLevels,
  focusOfTarget,
  hideNode,
  hideNodes,
  openRegion,
  pinNodes,
  type Target,
  unfocus,
  unpinNodes,
  wholeGraph,
} from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const graph = buildGraph(fixtureBytes('nav/loop.mlir').toString());
const op = (name: string): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => graph.info[o.id]!.results.some((r) => r.name === name))!,
});
const target = (node: Node): Target => ({ node, value: undefined, operand: undefined });
const shown = (state: NavState) => [...visibleNodes(graph, state).keys()].sort();
const has = (state: NavState, ...names: string[]) =>
  names.map((name) => visibleNodes(graph, state).has(nodeKey(op(name))));

const whole = wholeGraph(graph, initialState(graph, undefined));
const focused = (['producers', 'consumers'] as const).reduce(
  (state, way) => expandLevels(graph, state, op('%out'), way, 'all'),
  initialState(graph, focusOfTarget(graph, target(op('%out')))),
);
const open = openRegion(graph, focused, target(op('%r#0')));

describe('hiding several nodes', () => {
  it('hides them all and leaves the rest of the whole graph', () => {
    const after = hideNodes(graph, whole, [op('%lim'), op('%res')]);
    expect(has(after, '%lim', '%res', '%zero', '%w', '%out')).toEqual([
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(shown(after)).toHaveLength(shown(whole).length - 2);
  });

  it('skips the focus and keeps the state when nothing is left to hide', () => {
    const after = hideNodes(graph, focused, [op('%out'), op('%res')]);
    expect(has(after, '%out', '%res')).toEqual([true, false]);
    expect([...after.hidden.keys()]).toEqual([nodeKey(op('%res'))]);
    expect(hideNodes(graph, focused, [op('%out')])).toBe(focused);
    expect(hideNodes(graph, after, [op('%res')])).toBe(after);
    expect(hideNodes(graph, whole, [])).toBe(whole);
  });

  it('shows what hiding them one by one shows, in any order', () => {
    const names = ['%zero', '%r#0', '%m', '%next', '%lim', '%w'];
    for (const state of [whole, open, unfocus(graph, open), wholeGraph(graph, open)])
      for (const a of names)
        for (const b of names) {
          if (a === b) continue;
          const together = shown(hideNodes(graph, state, [op(a), op(b)]));
          const first = hideNode(graph, state, target(op(a)));
          expect(together, `${a} ${b}`).toEqual(shown(hideNode(graph, first, target(op(b)))));
          expect(together, `${b} ${a}`).toEqual(shown(hideNodes(graph, state, [op(b), op(a)])));
        }
  });

  it('unpins the ones that were pinned', () => {
    const pinned = pinNodes(graph, whole, [op('%lim'), op('%res'), op('%zero')]);
    const after = hideNodes(graph, pinned, [op('%lim'), op('%res')]);
    expect([...after.pinned.keys()]).toEqual([nodeKey(op('%zero'))]);
  });
});

describe('pinning several nodes', () => {
  it('pins those shown and not pinned yet, and unpins those pinned', () => {
    const one = pinNodes(graph, whole, [op('%lim')]);
    const two = pinNodes(graph, one, [op('%lim'), op('%res'), op('%m')]);
    // %m is in a closed region.
    expect([...two.pinned.keys()]).toEqual(['%lim', '%res'].map((n) => nodeKey(op(n))));
    expect(pinNodes(graph, two, [op('%lim'), op('%res')])).toBe(two);
    expect([...unpinNodes(two, [op('%lim'), op('%zero')]).pinned.keys()]).toEqual([
      nodeKey(op('%res')),
    ]);
    expect(unpinNodes(two, [op('%zero')])).toBe(two);
  });
});
