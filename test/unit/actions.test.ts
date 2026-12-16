import { describe, expect, it } from 'vitest';
import {
  collapseConsumers,
  collapseOperand,
  collapseProducers,
  definitionAt,
  expandConsumers,
  expandLevels,
  expandProducers,
  focusHere,
  focusOfTarget,
  hideNode,
  isExpanded,
  openRegion,
  resetView,
  showLevels,
  targetAt,
  toggleWay,
  traceOptions,
} from '../../src/core/nav/actions';
import { directionLevels, nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, sameState, visibleNodes } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: f32, %b: f32) -> f32 {', // 0
  '  %0 = arith.addf %a, %a : f32', // 1
  '  %1 = arith.negf %b : f32', // 2
  '  %2 = arith.mulf %0, %1 : f32', // 3
  '  %3 = arith.subf %2, %0 : f32', // 4
  '  %4 = arith.addf %3, %3 : f32', // 5
  '  return %4 : f32', // 6
  '}', // 7
];
const graph = buildGraph(TEXT.join('\n'));
const at = (line: number, column: number) => targetAt(graph, line, column)!;
const visibleLines = (state: NavState) =>
  [...visibleNodes(graph, state).values()]
    .map((n) => (n.kind === 'op' ? n.op.startLine : n.value.span.line * 100))
    .sort((a, b) => a - b);
const start = (line: number) => initialState(graph, focusAt(graph, line, 2)!);

describe('navigation actions', () => {
  it('expands producers of an op one step at a time', () => {
    let state = start(4); // %3: shows %2, %0, %4
    expect(visibleLines(state)).toEqual([1, 3, 4, 5]);
    state = expandProducers(graph, state, at(3, 2)); // %2's producers: %0, %1
    expect(visibleLines(state)).toEqual([1, 2, 3, 4, 5]);
  });

  it('expands only the operand under the cursor', () => {
    const state = expandProducers(graph, start(5), at(4, 18)); // cursor on %2 in %3's operands
    expect(visibleLines(state)).toEqual([3, 4, 5, 6]);
    expect(visibleLines(collapseOperand(graph, state, at(4, 18)))).toEqual([4, 5, 6]);
  });

  it('expands consumers of an op or of one result', () => {
    const state = expandConsumers(graph, start(2), at(3, 2)); // %1 shows %b and %2; %2's users add %3
    expect(visibleLines(start(2))).toEqual([0, 2, 3]);
    expect(visibleLines(state)).toEqual([0, 2, 3, 4]);
  });

  it('keeps what another expanded path still reaches when collapsing', () => {
    let state = start(4); // %3 reaches %0 directly and through %2
    state = expandProducers(graph, state, at(3, 2));
    expect(visibleLines(state)).toContain(1);
    state = collapseProducers(graph, state, at(3, 2));
    expect(visibleLines(state)).toEqual([1, 3, 4, 5]); // %0 stays (direct producer of %3), %1 goes
    state = collapseConsumers(graph, state, at(4, 2));
    expect(visibleLines(state)).toEqual([1, 3, 4]);
  });

  it('keeps reachable expansion points on Focus Here and expands the new focus', () => {
    let state = start(4);
    state = expandProducers(graph, state, at(3, 2)); // point on %2
    state = focusHere(graph, state, focusOfTarget(graph, at(3, 2)));
    expect(state.focus!.value!.name).toBe('%2');
    // %2 is expanded both ways now; the old %3 points are still reachable through %2's consumers.
    expect(visibleLines(state)).toEqual([1, 2, 3, 4, 5]);
    // The return wasn't shown: the view starts afresh around it.
    const far = focusHere(graph, state, focusOfTarget(graph, at(6, 2)));
    expect(visibleLines(far)).toEqual([5, 6]);
    expect(far.anchors.size).toBe(0);
  });

  it('keeps everything shown on Focus Here on a shown node', () => {
    let state = start(4); // %3: shows %2, %0, %4
    state = expandConsumers(graph, state, at(5, 2)); // %4's users: the return
    const before = visibleLines(state);
    expect(before).toEqual([1, 3, 4, 5, 6]);
    // The walk from the return goes up to %4 only; %3 now hangs from %4, with what it showed.
    const moved = focusHere(graph, state, focusOfTarget(graph, at(6, 2)));
    expect(nodeKey(moved.focus!.node)).toBe(nodeKey(at(6, 2).node));
    expect(visibleLines(moved)).toEqual(before);
    expect(moved.anchors.size).toBe(0);
    expect(visibleLines(collapseProducers(graph, moved, at(6, 2)))).toEqual([6]);
    // Reset View starts afresh around the new focus.
    expect(visibleLines(resetView(graph, moved))).toEqual([5, 6]);
  });

  it('keeps no anchor the new focus reaches on its own', () => {
    const state = expandProducers(graph, start(4), at(3, 2));
    const moved = focusHere(graph, state, focusOfTarget(graph, at(3, 2)));
    expect(moved.anchors.size).toBe(0);
  });

  it('keeps traced nodes on Focus Here', () => {
    const traced: NavState = { ...start(5), trace: { kind: 'directed', target: at(2, 2).node } };
    expect(visibleLines(traced)).toEqual([2, 3, 4, 5, 6]); // %4, %3, return; traced %2, %1
    const moved = focusHere(graph, traced, focusOfTarget(graph, at(4, 2)));
    expect(moved.trace).toBeUndefined();
    expect(visibleLines(moved)).toEqual([1, 2, 3, 4, 5, 6]); // %0 from %3's producers; %1 kept
  });

  it('resets to the initial state of the current focus', () => {
    let state = start(4);
    state = expandProducers(graph, state, at(3, 2));
    const reset = resetView(graph, state);
    expect(visibleLines(reset)).toEqual(visibleLines(start(4)));
  });
});

describe('expandLevels', () => {
  const focusNode = (state: NavState) => state.focus!.node;

  it('expands producers that many steps deep', () => {
    const initial = start(5); // %4: shows %3 and the return
    const levels = (n: number) =>
      visibleLines(expandLevels(graph, initial, focusNode(initial), 'producers', n));
    expect(levels(1)).toEqual(visibleLines(initial));
    expect(levels(2)).toEqual([1, 3, 4, 5, 6]); // %2, %0
    expect(levels(3)).toEqual([0, 1, 2, 3, 4, 5, 6]); // %1, %a
  });

  it('expands every level there is, and only the way asked', () => {
    const initial = start(5);
    const all = expandLevels(graph, initial, focusNode(initial), 'producers', 'all');
    expect(visibleLines(all)).toEqual([0, 0, 1, 2, 3, 4, 5, 6]); // %b too
    expect(
      visibleLines(expandLevels(graph, initial, focusNode(initial), 'consumers', 'all')),
    ).toEqual(visibleLines(initial));
  });

  it('expands consumers that many steps deep', () => {
    const initial = start(1); // %0: shows %a, %2 and %3
    const levels = (n: number | 'all') =>
      visibleLines(expandLevels(graph, initial, focusNode(initial), 'consumers', n));
    expect(levels(1)).toEqual([0, 1, 3, 4]);
    expect(levels(2)).toEqual([0, 1, 3, 4, 5]);
    expect(levels('all')).toEqual([0, 1, 3, 4, 5, 6]);
  });

  it('only adds to what is shown', () => {
    const initial = start(5);
    const deep = expandLevels(graph, initial, focusNode(initial), 'producers', 'all');
    expect(sameState(expandLevels(graph, deep, focusNode(deep), 'producers', 1), deep)).toBe(true);
  });
});

describe('showLevels', () => {
  const pick = (state: NavState, way: 'producers' | 'consumers', levels: number | 'all') =>
    showLevels(graph, state, state.focus!.node, way, levels);

  it('collapses what is farther, as well as expanding what is nearer', () => {
    const initial = start(5); // %4: shows %3 and the return
    const all = pick(initial, 'producers', 'all');
    expect(visibleLines(pick(all, 'producers', 2))).toEqual([1, 3, 4, 5, 6]);
    expect(sameState(pick(all, 'producers', 1), initial)).toBe(true);
    expect(sameState(pick(all, 'producers', 'all'), all)).toBe(true);
  });

  it('leaves the other way as it is', () => {
    const wide = pick(pick(start(3), 'consumers', 'all'), 'producers', 'all'); // %2
    expect(visibleLines(pick(wide, 'producers', 1))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(visibleLines(pick(wide, 'consumers', 1))).toEqual([0, 0, 1, 2, 3, 4]);
  });

  it('drops a trace that reaches past the level, and keeps a nearer one', () => {
    const initial = start(5);
    const traced = traceOptions(graph, initial, at(3, 2).node, true); // %2, two steps up
    if (traced.kind !== 'directed') throw new Error(traced.kind);
    expect(pick(traced.state, 'producers', 1).trace).toBeUndefined();
    expect(visibleLines(pick(traced.state, 'producers', 1))).toEqual(visibleLines(initial));
    expect(pick(traced.state, 'producers', 2).trace).toBeDefined();
    expect(pick(traced.state, 'consumers', 1).trace).toBeDefined();
  });

  it('collapses what an earlier focus kept shown', () => {
    const before = pick(start(2), 'consumers', 1); // %1, with %b
    const moved = focusHere(graph, pick(before, 'consumers', 'all'), {
      ...focusOfTarget(graph, at(5, 2)), // %4
    });
    expect(visibleLines(moved)).toContain(2);
    expect(visibleLines(pick(moved, 'producers', 1))).toEqual([4, 5, 6]);
  });

  it('shows exactly the levels asked for around a loop, whatever was expanded', () => {
    const loop = buildGraph(
      [
        'func.func @l(%n: index, %x: f32) -> f32 {', // 0
        '  %p = arith.negf %x : f32', // 1
        '  %r = scf.for %i = %n to %n step %n iter_args(%acc = %p) -> (f32) {', // 2
        '    %a = arith.addf %acc, %x : f32', // 3
        '    %b = arith.mulf %a, %a : f32', // 4
        '    %c = arith.negf %b : f32', // 5
        '    scf.yield %c : f32', // 6
        '  }', // 7
        '  %q = arith.negf %r : f32', // 8
        '  return %q : f32', // 9
        '}', // 10
      ].join('\n'),
    );
    for (const line of [1, 2, 3, 4, 5, 8]) {
      const focus = focusAt(loop, line, line > 2 && line < 8 ? 4 : 2)!;
      const each = directionLevels(loop, focus.node);
      let wide = initialState(loop, focus);
      for (const way of ['producers', 'consumers'] as const)
        wide = expandLevels(loop, wide, focus.node, way, 'all');
      wide = openRegion(loop, wide, targetAt(loop, 2, 2)!);
      for (const way of ['producers', 'consumers'] as const) {
        const other = each[way === 'producers' ? 'consumers' : 'producers'];
        for (const levels of [1, 2, 3]) {
          const shown = visibleNodes(loop, showLevels(loop, wide, focus.node, way, levels));
          for (const [key, level] of each[way])
            if (level <= levels) expect(shown.has(key), `${line} ${way} ${key}`).toBe(true);
          for (const key of other.keys()) expect(shown.has(key), `${line} ${key}`).toBe(true);
          // An opened region shows its whole body.
          if (shown.has(nodeKey(targetAt(loop, 2, 2)!.node))) continue;
          for (const key of shown.keys()) {
            const level = each[way].get(key) ?? 0;
            expect(level <= levels || other.has(key), `${line} ${way} ${key}`).toBe(true);
          }
        }
      }
    }
  });
});

describe('toggleWay', () => {
  it('expands a badge way, then collapses it', () => {
    const initial = start(4); // %3: shows %2, %0, %4
    const node = at(3, 2).node; // %2
    expect(isExpanded(initial, node, 'producers')).toBe(false);
    const expanded = toggleWay(graph, initial, node, 'producers');
    expect(visibleLines(expanded)).toEqual([1, 2, 3, 4, 5]);
    expect(isExpanded(expanded, node, 'producers')).toBe(true);
    expect(isExpanded(expanded, node, 'consumers')).toBe(false);
    expect(sameState(toggleWay(graph, expanded, node, 'producers'), initial)).toBe(true);
  });

  it('works on consumers too', () => {
    const initial = start(2); // %1: shows %b and %2
    const node = at(3, 2).node; // %2
    const expanded = toggleWay(graph, initial, node, 'consumers');
    expect(visibleLines(expanded)).toEqual([0, 2, 3, 4]);
    expect(isExpanded(expanded, node, 'consumers')).toBe(true);
    expect(sameState(toggleWay(graph, expanded, node, 'consumers'), initial)).toBe(true);
  });
});

describe('definitionAt', () => {
  const GENERIC = buildGraph(
    [
      'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
      '  %x = arith.negf %a : f32', // 1
      '  %y = linalg.generic ins(%x : f32) outs(%b : f32) {', // 2
      '  ^bb0(%in: f32, %out: f32):', // 3
      '    linalg.yield %in : f32', // 4
      '  } -> f32', // 5
      '}', // 6
    ].join('\n'),
  );
  const state = initialState(GENERIC, focusAt(GENERIC, 4, 17)!);

  it('goes from a labelled region argument to its operand', () => {
    const found = definitionAt(GENERIC, state, 3, 8, () => true)!;
    expect(found.value.name).toBe('%x');
    expect(found.state).toBeUndefined();
  });

  it('reveals a hidden definition by expanding that operand', () => {
    const found = definitionAt(GENERIC, state, 2, 28, () => false)!; // %x used by the generic
    expect(found.value.name).toBe('%x');
    expect(found.state!.points.size).toBe(state.points.size + 1);
  });

  it('returns the value itself on its own definition', () => {
    expect(definitionAt(GENERIC, state, 1, 3, () => true)!.value.name).toBe('%x');
  });
});

describe('no-op changes', () => {
  it('recognises a state that shows the same thing', async () => {
    const { sameState } = await import('../../src/core/nav/navState');
    const state = start(4);
    expect(sameState(state, expandProducers(graph, state, at(4, 2)))).toBe(true); // already expanded
    expect(sameState(state, expandProducers(graph, state, at(3, 2)))).toBe(false);
    expect(sameState(state, collapseOperand(graph, state, at(4, 2)))).toBe(true); // not on an operand
  });
});

describe('applicableActions', () => {
  it('reports what each action would change', async () => {
    const { applicableActions } = await import('../../src/core/nav/actions');
    const state = start(4); // focus %3: producers and consumers expanded
    expect(applicableActions(graph, state, at(4, 2))).toMatchObject({
      expandProducers: false,
      collapseProducers: true,
      expandConsumers: false,
      collapseConsumers: true,
      notFocus: false,
      onOperand: false,
    });
    expect(applicableActions(graph, state, at(3, 2))).toMatchObject({
      expandProducers: true,
      collapseProducers: false,
      notFocus: true,
    });
    expect(applicableActions(graph, state, at(4, 18))).toMatchObject({
      onOperand: true,
      expandOperand: true,
    });
  });
});

describe('consumers of values without uses', () => {
  it('offers nothing to expand', async () => {
    const { applicableActions } = await import('../../src/core/nav/actions');
    const g = buildGraph(['%x = foo.make : i32', '%dead = foo.use %x : i32'].join('\n'));
    const state = initialState(g, focusAt(g, 0, 0)!);
    const dead = targetAt(g, 1, 2)!;
    expect(applicableActions(g, state, dead).expandConsumers).toBe(false);
    expect(expandConsumers(g, state, dead)).toEqual(state);
  });
});

describe('hide', () => {
  // %3 shows %2, %0 and %4; expanding %2 adds %1, reached only through %2.
  const expanded = () => expandProducers(graph, start(4), at(3, 2));

  it('sends a node to a gap, with what is reached only through it', () => {
    const hidden = hideNode(graph, expanded(), at(3, 2));
    expect(visibleLines(expanded())).toEqual([1, 2, 3, 4, 5]);
    expect(visibleLines(hidden)).toEqual([1, 4, 5]); // %0 is still a direct producer
    expect(sameState(hidden, expanded())).toBe(false);
  });

  it('shows the node again when an expansion reaches it', () => {
    const hidden = hideNode(graph, expanded(), at(3, 2));
    const again = expandProducers(graph, hidden, at(4, 2)); // the focus's producers include %2
    expect(visibleLines(again)).toEqual([1, 2, 3, 4, 5]);
    expect(again.hidden.size).toBe(0);
  });

  it('never hides the focus', () => {
    const state = expanded();
    expect(hideNode(graph, state, at(4, 2))).toBe(state);
  });

  it('is cleared by Reset View and kept through a source edit', () => {
    const hidden = hideNode(graph, expanded(), at(3, 2));
    expect(resetView(graph, hidden).hidden.size).toBe(0);
    const edited = buildGraph(['// note', ...TEXT].join('\n'));
    const moved = rebaseState(graph, edited, hidden)!;
    expect([...moved.hidden.values()].map((n) => n.kind === 'op' && n.op.startLine)).toEqual([4]);
  });
});
