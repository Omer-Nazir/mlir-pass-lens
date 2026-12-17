import { describe, expect, it } from 'vitest';
import { fileDumps } from '../../src/core/dump/dumpRange';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  expandLevels,
  focusHere,
  focusOnly,
  hideNode,
  resetView,
  unfocus,
} from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeLabel, nodeLine } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { lineStyles } from '../../src/core/nav/lineStyles';
import { type FocusMatch, matchFocus } from '../../src/core/nav/matchFocus';
import {
  focusOnValue,
  initialState,
  type NavState,
  reachedPath,
  sameState,
  visibleNodes,
} from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { sourceAt } from '../../src/core/nav/render';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { shownLevels } from '../../src/core/nav/shownLevels';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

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

/** The dumps of a pass that splits each of two independent matmuls into eight ops at its location, and of one after it. */
const [BEFORE, SPLIT, RENAMED] = (() => {
  const lines = fixtureBytes('single/split.mlir').toString().split('\n');
  return fileDumps(lines).map((d) => graph(lines.slice(d.start, d.end + 1)));
})() as [SsaGraph, SsaGraph, SsaGraph];

const focusOn = (g: SsaGraph, name: string) => focusOnValue(g.values.find((v) => v.name === name)!);
const focusName = (match: FocusMatch | undefined) => match?.focus.value?.name;
const groupNames = (g: SsaGraph, match: FocusMatch | undefined) =>
  [...(match?.group.values() ?? [])].map((n) => nodeLabel(g, n));

describe('a focus a pass split into several ops', () => {
  const EIGHT = ['%0', '%1', '%2', '%3', '%4', '%5', '%6', '%7'];

  it('becomes all of them, with the one used outside them in focus', () => {
    const match = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
    expect(focusName(match)).toBe('%7');
    expect(groupNames(SPLIT, match)).toEqual(EIGHT);
    expect(match.atLocation).toBe(8);
  });

  it('leaves out what an independent op at another location became', () => {
    const match = matchFocus(BEFORE, focusOn(BEFORE, '%5'), SPLIT)!;
    expect(focusName(match)).toBe('%15');
    expect(groupNames(SPLIT, match)).toEqual(EIGHT.map((_, i) => `%${i + 8}`));
  });

  it('is found again from any of them', () => {
    for (const name of EIGHT)
      expect(focusName(matchFocus(SPLIT, focusOn(SPLIT, name), BEFORE)), name).toBe('%2');
  });

  it('is followed as a group by later steps, back and forth', () => {
    const { group } = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
    const next = matchFocus(SPLIT, focusOn(SPLIT, '%7'), RENAMED, group)!;
    expect(focusName(next)).toBe('%17');
    expect(groupNames(RENAMED, next)).toEqual(EIGHT.map((n) => `%1${n.slice(1)}`));
    // The pass left the group alone: another op of it in focus stays that op.
    const other = matchFocus(SPLIT, focusOn(SPLIT, '%2'), RENAMED, group)!;
    expect(focusName(other)).toBe('%12');
    expect(other.group.size).toBe(8);
    const back = matchFocus(RENAMED, next.focus, SPLIT, next.group)!;
    expect(groupNames(SPLIT, back)).toEqual(EIGHT);
    const start = matchFocus(SPLIT, back.focus, BEFORE, back.group)!;
    expect(focusName(start)).toBe('%2');
    expect(groupNames(BEFORE, start)).toEqual(['%0', '%1', '%2']);
  });

  it('leaves out ops that were at the location already and are still there', () => {
    const at = (text: string) => `${text} loc("m":1:1)`;
    const before = graph([
      at('%pad = tensor.pad %x : f32'),
      at('%conv = linalg.conv %pad : f32'),
      at('%sum = arith.addf %conv, %bias : f32'),
      'my.use %sum : f32',
    ]);
    const after = graph([
      at('%p = tensor.pad %x : f32'),
      at('%a = linalg.generic %p : f32'),
      at('%b = linalg.generic %a : f32'),
      at('%s = arith.addf %b, %bias : f32'),
      'my.use %s : f32',
    ]);
    const match = matchFocus(before, focusOn(before, '%conv'), after)!;
    expect(focusName(match)).toBe('%b');
    expect(groupNames(after, match)).toEqual(['%a', '%b']);
    expect(match.atLocation).toBe(4);
    // One the pass left alone is followed by itself.
    const sum = matchFocus(before, focusOn(before, '%sum'), after)!;
    expect(focusName(sum)).toBe('%s');
    expect(sum.group.size).toBe(0);
    const back = matchFocus(after, match.focus, before, match.group)!;
    expect(focusName(back)).toBe('%conv');
    expect(back.group.size).toBe(0);
  });

  it('counts ops in a region as part of the op around them, unless the focus is in it', () => {
    const at = (text: string) => `${text} loc("m":1:1)`;
    const body = (result: string, input: string, ops: string[]) => [
      `  ${result} = linalg.generic ins(${input} : f32) outs(%x : f32) {`,
      '  ^bb0(%in: f32, %out: f32):',
      ...ops.map((op) => `    ${at(op)}`),
      `  ${at('}')}`,
    ];
    const wrap = (lines: string[]) =>
      graph(['func.func @f(%x: f32) {', ...lines, '  my.use %r : f32', '}']);
    const named = wrap([`  ${at('%r = linalg.matmul %x : f32')}`]);
    const generics = wrap([
      ...body('%g', '%x', ['%m = arith.mulf %in, %in : f32', 'linalg.yield %m : f32']),
      ...body('%r', '%g', ['%s = arith.addf %in, %out : f32', 'linalg.yield %s : f32']),
    ]);
    const scalar = wrap([
      ...body('%g', '%x', ['%m = arith.muli %in, %in : f32', 'linalg.yield %m : f32']),
      ...body('%r', '%g', [
        '%e = arith.extf %in : f32',
        '%t = arith.addf %e, %out : f32',
        'linalg.yield %t : f32',
      ]),
    ]);
    const match = matchFocus(named, focusOn(named, '%r'), generics)!;
    expect(focusName(match)).toBe('%r');
    expect(groupNames(generics, match)).toEqual(['%g', '%r']);
    // In a region: the ops in regions, whose yield is no op to focus.
    const inside = matchFocus(generics, focusOn(generics, '%m'), scalar)!;
    expect(groupNames(scalar, inside)).toEqual(['%m', '%e']);
    expect(focusName(matchFocus(generics, focusOn(generics, '%m'), named))).toBe('%r');
  });

  it('finds the last writer when ops write to a buffer instead of giving results', () => {
    const at = (text: string) => `  ${text} loc("m":1:1)`;
    const before = graph([
      'func.func @f(%x: memref<4xf32>, %o: memref<4xf32>) {',
      at('linalg.matmul ins(%x : memref<4xf32>) outs(%o : memref<4xf32>)'),
      '  %v = memref.load %o[%i] : memref<4xf32>',
      '}',
    ]);
    const after = graph([
      'func.func @f(%x: memref<4xf32>, %o: memref<4xf32>) {',
      at('%t = memref.alloc() : memref<4xf32>'),
      at('linalg.generic ins(%x : memref<4xf32>) outs(%t : memref<4xf32>)'),
      at('linalg.generic ins(%t : memref<4xf32>) outs(%o : memref<4xf32>)'),
      at('memref.dealloc %t : memref<4xf32>'),
      '  %v = memref.load %o[%i] : memref<4xf32>',
      '}',
    ]);
    const op = before.structure.ops.find((o) => o.name === 'linalg.matmul')!;
    const match = matchFocus(before, { node: { kind: 'op', op }, value: undefined }, after)!;
    expect(match.group.size).toBe(4);
    expect(nodeLine(match.focus.node)).toBe(3);
  });

  it('is not made of ops whose location is unknown', () => {
    const before = graph(['%0 = a.x loc(unknown)', '%1 = b.y loc(unknown)']);
    const after = graph(['%0 = c.z loc(unknown)', '%1 = b.y loc(unknown)']);
    expect(matchFocus(before, focusOn(before, '%0'), after)).toBeUndefined();
    expect(matchFocus(before, focusOn(before, '%1'), after)?.by).toBe('position');
  });
});

describe('the group in a view', () => {
  const match = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
  const state: NavState = { ...initialState(SPLIT, match.focus), group: match.group };
  const target = (name: string) => ({
    node: focusOn(SPLIT, name).node,
    value: undefined,
    operand: undefined,
  });
  const shows = (s: NavState, name: string) =>
    visibleNodes(SPLIT, s).has(nodeKey(target(name).node));

  it('is shown, and marked in the editor and the graph', () => {
    expect([...match.group.keys()].every((key) => visibleNodes(SPLIT, state).has(key))).toBe(true);
    const { lines, rendered } = layoutView(SPLIT, state);
    const { group } = lineStyles(SPLIT, state, lines, rendered);
    const marked = [...group].map((line) => sourceAt(rendered, line)!).sort((a, b) => a - b);
    expect(marked).toEqual([...match.group.values()].map(nodeLine));
    const grouped = graphModel(SPLIT, state).nodes.filter((n) => n.grouped);
    expect(grouped.map((n) => n.id).sort()).toEqual([...match.group.keys()].sort());
    const fill = { kind: 'op', op: SPLIT.structure.ops.find((o) => o.name === 'linalg.fill')! };
    expect(reachedPath(SPLIT, state, fill as Node).map((s) => s.direction)).toEqual(['group']);
  });

  it('does not make the next pass show more levels', () => {
    expect(shownLevels(SPLIT, state)).toEqual({ producers: 1, consumers: 1 });
  });

  it('stays while the focus is in it', () => {
    const inside = focusHere(SPLIT, state, focusOn(SPLIT, '%2'));
    expect(inside.group).toBe(state.group);
    const outside = focusHere(SPLIT, state, focusOn(SPLIT, '%s'));
    expect(outside.group.size).toBe(0);
    // What was shown stays shown, as on any change of focus.
    expect(shows(outside, '%4')).toBe(true);
    expect(resetView(SPLIT, inside).group.size).toBe(8);
  });

  it('goes with Show Only Focus and Unfocus, and its ops can be hidden', () => {
    expect(visibleNodes(SPLIT, focusOnly(state)).size).toBe(1);
    const unfocused = unfocus(SPLIT, state);
    expect(unfocused.group.size).toBe(0);
    expect(shows(unfocused, '%4')).toBe(true);
    expect(shows(hideNode(SPLIT, state, target('%4')), '%4')).toBe(false);
  });

  it('outlives a window reload and a source edit', () => {
    const saved = JSON.parse(JSON.stringify(saveState(SPLIT, state))) as unknown;
    expect(sameState(loadState(SPLIT, saved)!, state)).toBe(true);
    expect(sameState({ ...state, group: new Map() }, state)).toBe(false);
    const { lines } = SPLIT.structure.scanned;
    const edited = graph(['', ...lines]);
    const moved = rebaseState(SPLIT, edited, state)!;
    expect([...moved.group.values()].map(nodeLine)).toEqual(
      [...state.group.values()].map((n) => nodeLine(n) + 1),
    );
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
