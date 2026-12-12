import { describe, expect, it } from 'vitest';
import { expandLevels } from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { matchFocus } from '../../src/core/nav/matchFocus';
import { initialState } from '../../src/core/nav/navState';
import { shownLevels } from '../../src/core/nav/shownLevels';
import { buildGraph } from '../../src/core/ssa/graph';

const graph = (lines: string[]) => buildGraph(lines.join('\n'));

describe('matchFocus', () => {
  it('finds the op with the same location, whatever its alias or name', () => {
    const before = graph([
      '#loc1 = loc("m.mlir":4:16)',
      'func.func @f(%a: f32) -> f32 {',
      '  %0 = arith.addf %a, %a : f32 loc("m.mlir":2:2)',
      '  %1 = arith.mulf %0, %0 : f32 loc(#loc1)',
      '  return %1 : f32',
      '}',
    ]);
    const after = graph([
      '#loc7 = loc("m.mlir":4:16)',
      'func.func @f(%a: f32) -> f32 {',
      '  %0 = arith.mulf %a, %a : f32 loc("m.mlir":2:2)',
      '  %1 = arith.addf %0, %0 : f32 loc("m.mlir":3:3)',
      '  %2 = arith.mulf %1, %1 : f32 loc(#loc7)',
      '  return %2 : f32',
      '}',
    ]);
    const match = matchFocus(before, focusAt(before, 3, 3)!, after)!;
    expect(match.by).toBe('location');
    expect(match.focus.value?.name).toBe('%2');
  });

  it('prefers the same name among ops at one location, and counts them', () => {
    const before = graph(['%0 = arith.addf %a, %a : f32 loc("m":1:1)']);
    const after = graph([
      '%0 = arith.mulf %a, %a : f32 loc("m":1:1)',
      '%1 = arith.addf %0, %0 : f32 loc("m":1:1)',
      '%2 = arith.addf %1, %1 : f32 loc("m":1:1)',
    ]);
    const match = matchFocus(before, focusAt(before, 0, 1)!, after)!;
    expect(match.focus.value?.name).toBe('%1');
    expect(match.candidates).toBe(2);
  });

  it('without locations, takes the op of the same name in the same order', () => {
    const before = graph(['%0 = a.x', '%1 = b.y', '%2 = a.x', '%3 = a.x']);
    const after = graph(['%c = c.z', '%9 = a.x', '%8 = a.x', '%7 = a.x']);
    const match = matchFocus(before, focusAt(before, 2, 1)!, after)!;
    expect(match.by).toBe('position');
    expect(match.focus.value?.name).toBe('%8');
  });

  it('else the op of that name nearest in the text; none without one', () => {
    const before = graph(['%0 = a.x', '%1 = b.y', '%2 = b.y', '%3 = b.y', '%4 = a.x']);
    const after = graph(['%0 = a.x', '%1 = a.x', '%2 = b.y', '%3 = b.y', '%4 = b.y', '%5 = a.x']);
    expect(matchFocus(before, focusAt(before, 4, 1)!, after)!.focus.value?.name).toBe('%5');
    expect(matchFocus(before, focusAt(before, 1, 1)!, graph(['%0 = c.z']))).toBeUndefined();
  });

  it('maps a result and a region argument to the same one of the matched op', () => {
    const text = [
      'func.func @f(%a: f32, %b: f32) -> f32 {',
      '  %0:2 = foo.two %a : f32, f32',
      '  return %0#1 : f32',
      '}',
    ];
    const before = graph(text);
    const after = graph(text);
    expect(matchFocus(before, focusAt(before, 0, 23)!, after)!.focus.value?.name).toBe('%b');
    const second = before.values.find((v) => v.name === '%0#1')!;
    const match = matchFocus(
      before,
      {
        node: {
          kind: 'op',
          op: second.def.kind === 'result' ? second.def.op : before.structure.ops[0]!,
        },
        value: second,
      },
      after,
    )!;
    expect(match.focus.value?.name).toBe('%0#1');
  });
});

describe('shownLevels', () => {
  it('counts the farthest producer and consumer shown', () => {
    const g = graph(['%0 = a.x', '%1 = a.y %0', '%2 = a.z %1', '%3 = a.w %2', '%4 = a.v %3']);
    let state = initialState(g, focusAt(g, 2, 1)!);
    expect(shownLevels(g, state)).toEqual({ producers: 1, consumers: 1 });
    state = expandLevels(g, state, state.focus!.node, 'consumers', 'all');
    expect(shownLevels(g, state)).toEqual({ producers: 1, consumers: 2 });
  });
});
