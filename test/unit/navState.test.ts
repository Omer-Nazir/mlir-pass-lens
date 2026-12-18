import { describe, expect, it } from 'vitest';
import { nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, visibleNodes } from '../../src/core/nav/navState';
import { nodeLines } from '../../src/core/nav/nodeLines';
import {
  gapsWithoutAliases,
  locationText,
  NAV_HEADER,
  renderView,
  shownDocLine,
  sourceAt,
} from '../../src/core/nav/render';
import { buildGraph } from '../../src/core/ssa/graph';

export const CHAIN = [
  'func.func @f(%arg0: f32) -> f32 {', // 0
  '  %0 = arith.addf %arg0, %arg0 : f32', // 1
  '  %1 = arith.mulf %0, %0 : f32', // 2
  '  %2 = arith.subf %1, %0 : f32', // 3
  '  %3 = arith.negf %2 : f32', // 4
  '  memref.store %3, %m[] : memref<f32>', // 5
  '  return %3 : f32', // 6
  '}', // 7
];

function visibleLinesOf(lines: string[], line: number, column = 2) {
  const graph = buildGraph(lines.join('\n'));
  const focus = focusAt(graph, line, column)!;
  const state = initialState(graph, focus);
  const nodes = [...visibleNodes(graph, state).values()];
  return { graph, focus, state, lines: nodes.flatMap(nodeLines).sort((a, b) => a - b) };
}

describe('focusAt', () => {
  const graph = buildGraph(CHAIN.join('\n'));
  it('focuses the value under the cursor, or the first result of the op on the line', () => {
    expect(focusAt(graph, 2, 18)!.value!.name).toBe('%0'); // a use of %0
    expect(focusAt(graph, 2, 40)!.value!.name).toBe('%1'); // elsewhere on the op line
    expect(focusAt(graph, 0, 15)!.value!.name).toBe('%arg0');
  });
  it('focuses an op without results as the op itself', () => {
    const focus = focusAt(graph, 5, 30)!;
    expect(focus.value).toBeUndefined();
    expect(focus.node).toMatchObject({ kind: 'op', op: { name: 'memref.store' } });
  });
});

describe('initial state', () => {
  it('shows the focus with its immediate producers and consumers only', () => {
    expect(visibleLinesOf(CHAIN, 2).lines).toEqual([1, 2, 3]);
    // %2: producers %1 and %0, consumer %3; not %arg0 or the store.
    expect(visibleLinesOf(CHAIN, 3).lines).toEqual([1, 2, 3, 4]);
  });

  it('expands the focus in both directions and nothing else', () => {
    const { state, graph, focus } = visibleLinesOf(CHAIN, 3);
    expect([...state.points.keys()].sort()).toEqual(
      [`C:${focus.value!.id}`, `P:${graph.structure.ops[3]!.id}`].sort(),
    );
  });

  it('shows a block argument focus where it is declared', () => {
    const { lines, focus } = visibleLinesOf(CHAIN, 0, 15);
    expect(nodeKey(focus.node)).toMatch(/^arg:/);
    expect(lines).toEqual([0, 1]);
  });
});

describe('renderView', () => {
  const source = ['a', '  b', '  c', '  d', 'e'];
  it('keeps the whole text in gaps mode and folds hidden runs under the line above', () => {
    const view = renderView(source, new Set([0, 4]));
    expect(view.text).toBe([NAV_HEADER, ...source].join('\n'));
    expect(view.gaps).toEqual([{ line: 1, end: 4 }]);
    expect(view.docLineOf.get(2)).toBe(3);
    expect(view.lines.map((l) => l.kind)).toEqual([
      'header',
      'source',
      'hidden',
      'hidden',
      'hidden',
      'source',
    ]);
  });

  it('folds a hidden run at the top under the header, so none of it stays on screen', () => {
    const view = renderView(source, new Set([3, 4]));
    expect(view.gaps).toEqual([{ line: 0, end: 3 }]);
    expect(sourceAt(view, 0)).toBeUndefined();
    expect(shownDocLine(view, 0)).toBeUndefined();
    expect(renderView(source, new Set([1, 2, 3, 4])).gaps).toEqual([{ line: 0, end: 1 }]);
    expect(renderView(source, new Set([0, 1, 2, 3, 4])).gaps).toEqual([]);
  });

  it('leaves the empty line after a final newline out of gaps, as VS Code cannot fold it', () => {
    const ended = [...source, ''];
    expect(renderView(ended, new Set([0, 4])).gaps).toEqual([{ line: 1, end: 4 }]);
    expect(renderView(ended, new Set([0, 1])).gaps).toEqual([{ line: 2, end: 5 }]);
    expect(renderView(['a', ''], new Set([0])).gaps).toEqual([]);
    expect(renderView([''], new Set()).gaps).toEqual([]);
    expect(
      gapsWithoutAliases(renderView(ended, new Set([0, 1])), locationText(ended), true),
    ).toEqual([{ line: 2, end: 5 }]);
  });
});

describe('hidden locations', () => {
  const source = [
    '#loc1 = loc("x":1:1)', // 0
    '#map = affine_map<(d0) -> (d0)>', // 1
    '#loc2 = loc("x":2:1)', // 2
    '#loc3 = loc("x":3:1)', // 3
    '%0 = foo.bar loc(#loc1)', // 4
    '%1 = foo.baz %0 : f32', // 5
    '#loc4 = loc("x":4:1)', // 6
  ];
  const text = locationText(source);

  it('are the loc(...) of ops and the lines that define aliases', () => {
    expect(text.spans).toEqual([{ line: 4, start: 12, end: 23 }]);
    expect([...text.aliasLines]).toEqual([0, 2, 3, 6]);
  });

  it('fold only the alias lines while all IR shows', () => {
    const view = renderView(source, new Set([4]));
    expect(gapsWithoutAliases(view, text, false)).toEqual([
      { line: 0, end: 1 },
      { line: 2, end: 4 },
      { line: 6, end: 7 },
    ]);
  });

  it('join the gaps of a collapsed view', () => {
    const view = renderView(source, new Set([1, 3, 4]));
    expect(gapsWithoutAliases(view, text, true)).toEqual([
      { line: 0, end: 1 },
      { line: 2, end: 4 },
      { line: 5, end: 7 },
    ]);
    const withoutLocations = renderView(CHAIN, new Set([1, 2]));
    expect(gapsWithoutAliases(withoutLocations, locationText(CHAIN), true)).toEqual(
      withoutLocations.gaps,
    );
  });
});

describe('rebaseState', () => {
  it('finds the focus and points again after an edit and drops what is gone', async () => {
    const { rebaseState } = await import('../../src/core/nav/rebase');
    const before = buildGraph(CHAIN.join('\n'));
    const state = initialState(before, focusAt(before, 3, 2)!);
    const edited = ['// note', ...CHAIN];
    const after = buildGraph(edited.join('\n'));
    const moved = rebaseState(before, after, state)!;
    expect(moved.focus!.value!.span.line).toBe(4);
    expect(moved.points.size).toBe(state.points.size);

    const gone = buildGraph(CHAIN.filter((_, i) => i !== 3).join('\n'));
    expect(rebaseState(before, gone, state)).toBeUndefined();
  });
});
