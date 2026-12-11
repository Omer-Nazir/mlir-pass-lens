import { describe, expect, it } from 'vitest';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type RemainingIr } from '../../src/core/nav/navState';
import { NAV_HEADER } from '../../src/core/nav/render';
import { layoutView, viewLines } from '../../src/core/nav/viewLines';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  '#map = affine_map<(d0) -> (d0)>', // 0
  '#enc = #iree.encoding<maps = [#map]>', // 1
  '#unused = affine_map<() -> ()>', // 2
  'func.func @f(%a: tensor<4xf32, #enc>, %b: tensor<4xf32>) -> tensor<4xf32> {', // 3
  '  %scale = arith.constant 2.0 : f32', // 4
  '  %g = linalg.generic {indexing_maps = [#map, #map]} ins(%a : tensor<4xf32, #enc>) outs(%b : tensor<4xf32>) {', // 5
  '  ^bb0(%in: f32, %out: f32):', // 6
  '    %x = arith.addf %in, %in : f32', // 7
  '    %m = arith.mulf %x, %scale : f32', // 8
  '    %y = arith.negf %m : f32', // 9
  '    linalg.yield %y : f32', // 10
  '  } -> tensor<4xf32>', // 11
  '  return %g : tensor<4xf32>', // 12
  '}', // 13
];

function layout(line: number, column: number, mode: RemainingIr = 'gaps') {
  const graph = buildGraph(TEXT.join('\n'));
  const state = initialState(graph, focusAt(graph, line, column)!, mode);
  return { graph, state, lines: viewLines(graph, state), view: layoutView(graph, state) };
}

describe('viewLines', () => {
  it('adds the enclosing op frames as context lines', () => {
    const { lines } = layout(4, 3); // %scale: consumer is the generic
    expect([...lines.nodeLines.keys()].sort((a, b) => a - b)).toEqual([4, 5, 11]);
    expect(lines.context.has(3)).toBe(true); // func header
    expect(lines.context.has(13)).toBe(true); // func closing brace
  });

  it('reveals the use site of a captured value with its context, not the whole body', () => {
    const { lines } = layout(4, 3);
    expect(lines.useSites).toMatchObject([{ line: 8, owner: { name: 'linalg.generic' } }]);
    expect(lines.shown.has(8)).toBe(true);
    expect(lines.shown.has(6)).toBe(true); // the ^bb0 label around it
    expect(lines.shown.has(7)).toBe(false);
    expect(lines.shown.has(9)).toBe(false);
  });

  it('folds a region body that holds no other shown op as one gap under the header', () => {
    const { lines, view } = layout(4, 3); // %scale: the generic shows ^bb0 and a use site
    const doc = (line: number) => view.rendered.docLineOf.get(line)!;
    expect([...lines.foldedBodies].sort((a, b) => a - b)).toEqual([6, 7, 8, 9, 10]);
    // One gap for the body, one for what follows the op: none in between.
    const atOp = view.rendered.gaps.filter((g) => g.line >= doc(5) && g.line <= doc(11));
    expect(atOp).toEqual([
      { line: doc(5), end: doc(10) },
      { line: doc(11), end: doc(12) },
    ]);
    // Hidden mode has no gaps: the label and use site stay in the text.
    const hidden = layout(4, 3, 'hidden').view.rendered.text.split('\n');
    expect(hidden).toContain(TEXT[6]);
    expect(hidden).toContain(TEXT[8]);
  });

  it('leaves a body open when it holds another shown op', () => {
    expect(layout(8, 5).lines.foldedBodies.size).toBe(0); // %m inside the body is the focus
  });

  it('shows inner ops by the normal rules and their enclosing frames as context', () => {
    const { lines } = layout(8, 5); // %m inside the body
    expect(lines.nodeLines.has(8)).toBe(true);
    expect(lines.context.has(5)).toBe(true);
    expect(lines.context.has(11)).toBe(true);
    expect(lines.context.has(6)).toBe(true);
  });

  it('keeps every alias a shown line uses, transitively, but not unused ones', () => {
    const { lines } = layout(5, 3); // the generic: uses #map and #enc
    expect(lines.aliases).toEqual([0, 1]);
  });

  it('puts aliases at the top in hidden mode and in place in gaps mode', () => {
    const hidden = layout(5, 3, 'hidden').view.rendered.text.split('\n');
    expect(hidden.slice(0, 2)).toEqual([TEXT[0], TEXT[1]]);
    expect(hidden).not.toContain(TEXT[2]);
    const gaps = layout(5, 3, 'gaps').view.rendered;
    expect(gaps.text).toBe([NAV_HEADER, ...TEXT].join('\n'));
    expect(gaps.lines[gaps.docLineOf.get(2)!]).toEqual({ kind: 'hidden', source: 2 }); // the unused alias stays folded
  });
});
