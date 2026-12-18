import { describe, expect, it } from 'vitest';
import {
  expandProducers,
  hideNode,
  targetAt,
  unhideAll,
  unhideNodes,
  wholeGraph,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { shownHidden } from '../../src/core/nav/hiddenNodes';
import { lineStyles } from '../../src/core/nav/lineStyles';
import { initialState, type NavState, sameState, visibleNodes } from '../../src/core/nav/navState';
import { layoutView } from '../../src/core/nav/viewLines';
import { graphModel } from '../../src/core/graph/graphModel';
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
const lines = (nodes: Iterable<{ kind: string }>) =>
  [...nodes]
    .map((n) => {
      const node = n as ReturnType<typeof at>['node'];
      return node.kind === 'op' ? node.op.startLine : node.value.span.line * 100;
    })
    .sort((a, b) => a - b);
const visibleLines = (state: NavState) => lines(visibleNodes(graph, state).values());

// Focus %3 with %2's producers expanded, then %2 hidden: %1 was reached only through it.
const withHidden = () =>
  hideNode(
    graph,
    expandProducers(graph, initialState(graph, focusAt(graph, 4, 2)!), at(3, 2)),
    at(3, 2),
  );

describe('hidden nodes shown', () => {
  it('are the hidden nodes next to what the view shows, not what lies beyond them', () => {
    const state = withHidden();
    expect(visibleLines(state)).toEqual([1, 4, 5]);
    expect(lines(shownHidden(graph, state).values())).toEqual([3]);
  });

  it('are none in a view with nothing hidden', () => {
    expect(shownHidden(graph, initialState(graph, focusAt(graph, 4, 2)!)).size).toBe(0);
  });

  it('include hidden ops in the open regions of the whole graph', () => {
    const whole = wholeGraph(graph, initialState(graph, undefined));
    const hidden = hideNode(graph, whole, at(2, 2));
    expect(visibleLines(hidden)).not.toContain(2);
    expect(lines(shownHidden(graph, hidden).values())).toEqual([2]);
  });
});

describe('unhide', () => {
  it('brings one node back, with what was reached only through it', () => {
    const state = withHidden();
    const node = state.hidden.get(nodeKey(at(3, 2).node))!;
    const back = unhideNodes(state, [node]);
    expect(visibleLines(back)).toEqual([1, 2, 3, 4, 5]);
    expect(back.hidden.size).toBe(0);
    expect(sameState(back, state)).toBe(false);
  });

  it('changes nothing on a node that is not hidden', () => {
    const state = withHidden();
    expect(unhideNodes(state, [at(4, 2).node])).toBe(state);
  });

  it('All brings every hidden node back', () => {
    const state = hideNode(graph, withHidden(), at(1, 2));
    expect(state.hidden.size).toBe(2);
    const back = unhideAll(state);
    expect(visibleLines(back)).toEqual([1, 2, 3, 4, 5]);
    expect(unhideAll(back)).toBe(back);
  });
});

describe('a view that shows its hidden nodes', () => {
  it('shows their lines, apart from its own nodes, and styles them as hidden', () => {
    const state = withHidden();
    const hidden = shownHidden(graph, state);
    const { lines: plain } = layoutView(graph, state);
    expect(plain.shown.has(3)).toBe(false);
    const { lines: view, rendered } = layoutView(graph, state, hidden);
    expect(view.shown.has(3)).toBe(true);
    expect([...view.hiddenLines.keys()]).toEqual([3]);
    expect(view.nodeLines.has(3)).toBe(false);
    expect(view.context.has(3)).toBe(false);
    // What lies beyond the hidden node stays out.
    expect(view.shown.has(2)).toBe(false);
    const styles = lineStyles(graph, state, view, rendered);
    expect([...styles.hidden]).toEqual([rendered.docLineOf.get(3)]);
    expect(styles.roleLines.has(rendered.docLineOf.get(3)!)).toBe(false);
  });

  it('draws them in its graph, marked, with their lines to what is shown and nothing to do but Unhide', () => {
    const state = withHidden();
    const key = nodeKey(at(3, 2).node);
    const without = graphModel(graph, state);
    expect(without.nodes.map((n) => n.id)).not.toContain(key);
    expect(without.hidden).toEqual({ shown: false, count: 1 });

    const model = graphModel(graph, state, undefined, true);
    expect(model.hidden).toEqual({ shown: true, count: 1 });
    const node = model.nodes.find((n) => n.id === key)!;
    expect(node).toMatchObject({ hidden: true, ways: [], expanded: [], region: undefined });
    expect(model.nodes.filter((n) => n.hidden)).toHaveLength(1);
    const focus = nodeKey(at(4, 2).node);
    expect(model.edges.some((e) => e.source === key && e.target === focus)).toBe(true);
  });
});
