import { describe, expect, it } from 'vitest';
import {
  canOpenRegion,
  closeRegion,
  expandConsumers,
  expandLevels,
  focusHere,
  focusOfTarget,
  openRegion,
  showLevels,
  type Target,
  traceOptions,
} from '../../src/core/nav/actions';
import { directionLevels, type Node, nodeKey, nodeLabel } from '../../src/core/nav/dataflow';
import { initialState, type NavState, traceOf, visibleNodes } from '../../src/core/nav/navState';
import { enclosingOps } from '../../src/core/nav/regions';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const graph = buildGraph(fixtureBytes('nav/loop.mlir').toString());
const whole = (node: Node): Target => ({ node, value: undefined, operand: undefined });
const ops = graph.structure.ops.map((op): Node & { kind: 'op' } => ({ kind: 'op', op }));
/** The op defining `name`, or the nth op called that. */
const op = (name: string, nth = 0) =>
  ops.filter(
    ({ op: o }) => o.name === name || graph.info[o.id]!.results.some((r) => r.name === name),
  )[nth]!;
const start = (node: Node) => initialState(graph, focusOfTarget(graph, whole(node)));
const refocus = (state: NavState, node: Node) =>
  focusHere(graph, state, focusOfTarget(graph, whole(node)));
const shown = (state: NavState) => [...visibleNodes(graph, state).values()];
const labels = (state: NavState) =>
  shown(state)
    .map((n) => nodeLabel(graph, n))
    .sort();
const inside = (node: Node, owner: Node & { kind: 'op' }) => enclosingOps(node).includes(owner.op);

const outer = op('scf.for');
const inner = op('scf.for', 1);

/** From the inner loop, the outer one shown by expanding, then made the focus. */
function fromInner(): NavState {
  let state = start(inner);
  state = expandLevels(graph, state, inner, 'consumers', 3);
  expect(shown(state).some((n) => nodeKey(n) === nodeKey(outer))).toBe(true);
  return refocus(state, outer);
}

describe('after Focus Here from inside a region', () => {
  it('hides the whole body when the region is closed, and keeps what is outside', () => {
    const state = fromInner();
    const open = openRegion(graph, state, whole(outer));
    const closed = closeRegion(graph, open, whole(outer));
    expect(shown(open).some((n) => inside(n, outer))).toBe(true);
    expect(shown(closed).filter((n) => inside(n, outer))).toEqual([]);
    expect(labels(closed)).toEqual(
      shown(open)
        .filter((n) => !inside(n, outer))
        .map((n) => nodeLabel(graph, n))
        .sort(),
    );
    // Opening it again shows the body.
    expect(shown(openRegion(graph, closed, whole(outer))).some((n) => inside(n, outer))).toBe(true);
  });

  it('keeps the closed op itself, also when only its body led to it', () => {
    // The while loop is the focus: nothing but the old focus in the outer loop reaches it.
    const state = expandConsumers(graph, fromInner(), whole(op('%out')));
    const moved = openRegion(graph, refocus(state, op('scf.while')), whole(outer));
    const closed = closeRegion(graph, moved, whole(outer));
    expect(shown(closed).filter((n) => inside(n, outer))).toEqual([]);
    expect(shown(closed).map(nodeKey)).toContain(nodeKey(outer));
  });

  it('clears a trace into the region when it is closed', () => {
    // %m is in the loop, and feeds the result %out uses.
    const found = traceOptions(graph, start(op('%out')), op('%m'), false);
    if (found.kind !== 'directed') throw new Error(found.kind);
    const state = openRegion(graph, found.state, whole(outer));
    expect(traceOf(graph, state)!.nodes.has(nodeKey(op('%m')))).toBe(true);
    const closed = closeRegion(graph, state, whole(outer));
    expect(closed.trace).toBeUndefined();
    expect(shown(closed).filter((n) => inside(n, outer))).toEqual([]);
  });

  it('leaves only the producers and consumers asked for on a Levels choice', () => {
    const state = expandConsumers(graph, fromInner(), whole(op('%out')));
    let levels = refocus(state, op('scf.while'));
    expect(shown(levels).map(nodeKey)).toContain(nodeKey(op('%next')));
    levels = showLevels(graph, levels, op('scf.while'), 'producers', 1);
    levels = showLevels(graph, levels, op('scf.while'), 'consumers', 1);
    expect(labels(levels)).toEqual(labels(start(op('scf.while'))));
    expect(levels.anchors.size).toBe(0);
  });
});

describe('every move of the focus', () => {
  /** Each op as the focus, all expanded, then each shown op as the next focus. */
  function* moves(): Generator<{ name: string; state: NavState; focus: Node }> {
    for (const from of ops) {
      let state = start(from);
      for (const way of ['producers', 'consumers'] as const)
        state = expandLevels(graph, state, from, way, 'all');
      for (const focus of shown(state)) {
        const name = `${nodeLabel(graph, from)} > ${nodeLabel(graph, focus)}`;
        yield { name, state: refocus(state, focus), focus };
      }
    }
  }

  it('closes a region with all in it, and only that', () => {
    for (const { name, state, focus } of moves())
      for (const region of shown(state)) {
        if (region.kind !== 'op' || !canOpenRegion(graph, state, region)) continue;
        const open = openRegion(graph, state, whole(region));
        const closed = closeRegion(graph, open, whole(region));
        // Around the focus, what its own walk shows in the region stays.
        const outside = inside(focus, region)
          ? shown(state)
          : shown(open).filter((n) => !inside(n, region));
        expect(labels(closed), `${name}, ${nodeLabel(graph, region)}`).toEqual(
          outside.map((n) => nodeLabel(graph, n)).sort(),
        );
      }
  });

  it('leaves nothing unrelated on a Levels choice, and the other way as it was', () => {
    for (const { name, state, focus } of moves()) {
      const each = directionLevels(graph, focus);
      for (const way of ['producers', 'consumers'] as const)
        for (const levels of [1, 2]) {
          const other = each[way === 'producers' ? 'consumers' : 'producers'];
          const wanted = [
            nodeKey(focus),
            ...[...each[way]].filter(([, level]) => level <= levels).map(([key]) => key),
            ...shown(state)
              .map(nodeKey)
              .filter((key) => other.has(key)),
          ];
          const after = showLevels(graph, state, focus, way, levels);
          expect(new Set(shown(after).map(nodeKey)), `${name}, ${way} ${levels}`).toEqual(
            new Set(wanted),
          );
        }
    }
  });
});
