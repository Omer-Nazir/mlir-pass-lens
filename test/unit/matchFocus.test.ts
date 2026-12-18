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
  type Focus,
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
const coFocusNames = (g: SsaGraph, match: FocusMatch | undefined) =>
  [...(match?.coFocus.values() ?? [])].map((n) => nodeLabel(g, n));

describe('a focus a pass split into several ops', () => {
  const EIGHT = ['%0', '%1', '%2', '%3', '%4', '%5', '%6', '%7'];

  it('becomes all of them, with the one used outside them in focus', () => {
    const match = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
    expect(focusName(match)).toBe('%7');
    expect(coFocusNames(SPLIT, match)).toEqual(EIGHT);
    expect(match.atLocation).toBe(8);
  });

  it('leaves out what an independent op at another location became', () => {
    const match = matchFocus(BEFORE, focusOn(BEFORE, '%5'), SPLIT)!;
    expect(focusName(match)).toBe('%15');
    expect(coFocusNames(SPLIT, match)).toEqual(EIGHT.map((_, i) => `%${i + 8}`));
  });

  it('is found again from any of them', () => {
    for (const name of EIGHT)
      expect(focusName(matchFocus(SPLIT, focusOn(SPLIT, name), BEFORE)), name).toBe('%2');
  });

  it('is followed as a co-focus by later steps, back and forth', () => {
    const { coFocus } = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
    const next = matchFocus(SPLIT, focusOn(SPLIT, '%7'), RENAMED, coFocus)!;
    expect(focusName(next)).toBe('%17');
    expect(coFocusNames(RENAMED, next)).toEqual(EIGHT.map((n) => `%1${n.slice(1)}`));
    // The pass left the co-focus alone: another op of it in focus stays that op.
    const other = matchFocus(SPLIT, focusOn(SPLIT, '%2'), RENAMED, coFocus)!;
    expect(focusName(other)).toBe('%12');
    expect(other.coFocus.size).toBe(8);
    const back = matchFocus(RENAMED, next.focus, SPLIT, next.coFocus)!;
    expect(coFocusNames(SPLIT, back)).toEqual(EIGHT);
    const start = matchFocus(SPLIT, back.focus, BEFORE, back.coFocus)!;
    expect(focusName(start)).toBe('%2');
    expect(coFocusNames(BEFORE, start)).toEqual(['%0', '%1', '%2']);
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
    expect(coFocusNames(after, match)).toEqual(['%a', '%b']);
    expect(match.atLocation).toBe(4);
    // One the pass left alone is followed by itself.
    const sum = matchFocus(before, focusOn(before, '%sum'), after)!;
    expect(focusName(sum)).toBe('%s');
    expect(sum.coFocus.size).toBe(0);
    const back = matchFocus(after, match.focus, before, match.coFocus)!;
    expect(focusName(back)).toBe('%conv');
    expect(back.coFocus.size).toBe(0);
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
    expect(coFocusNames(generics, match)).toEqual(['%g', '%r']);
    // In a region: the ops in regions, whose yield is no op to focus.
    const inside = matchFocus(generics, focusOn(generics, '%m'), scalar)!;
    expect(coFocusNames(scalar, inside)).toEqual(['%m', '%e']);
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
    expect(match.coFocus.size).toBe(4);
    expect(nodeLine(match.focus.node)).toBe(3);
  });

  it('is not made of ops whose location is unknown', () => {
    const before = graph(['%0 = a.x loc(unknown)', '%1 = b.y loc(unknown)']);
    const after = graph(['%0 = c.z loc(unknown)', '%1 = b.y loc(unknown)']);
    expect(matchFocus(before, focusOn(before, '%0'), after)).toBeUndefined();
    expect(matchFocus(before, focusOn(before, '%1'), after)?.by).toBe('position');
  });
});

describe('a focus merged with other ops, at a fused location', () => {
  /** Real dumps: IREE puts dispatches in an execution region, then two of them in a concurrent one. */
  const [LOOSE, EXECUTED, CONCURRENT] = (() => {
    const lines = fixtureBytes('single/fused.mlir').toString().split('\n');
    return fileDumps(lines).map((d) => graph(lines.slice(d.start, d.end + 1)));
  })() as [SsaGraph, SsaGraph, SsaGraph];
  const dispatch = (g: SsaGraph, n: number): Focus => {
    const op = g.structure.ops.filter((o) => o.name === 'stream.async.dispatch')[n]!;
    return focusOnValue(g.info[op.id]!.results[0]!);
  };
  const targets = (g: SsaGraph, match: FocusMatch | undefined) =>
    [...(match?.coFocus.values() ?? [])].map(
      (n) => /dispatch_\d/.exec(g.structure.scanned.lines[nodeLine(n)]!)?.[0],
    );

  it('goes back to every op it was made of, in its own function', () => {
    const match = matchFocus(EXECUTED, focusOn(EXECUTED, '%results'), LOOSE)!;
    expect(match.by).toBe('fused');
    expect(targets(LOOSE, match)).toEqual(['dispatch_0', 'dispatch_1', 'dispatch_2']);
    expect(focusName(match)).toBe('%4');
    const two = matchFocus(CONCURRENT, focusOn(CONCURRENT, '%4#0'), EXECUTED)!;
    expect(targets(EXECUTED, two)).toEqual(['dispatch_0', 'dispatch_1']);
  });

  it('leaves an op that is still there itself, not the region now around it', () => {
    for (const n of [0, 1, 2]) {
      const match = matchFocus(LOOSE, dispatch(LOOSE, n), EXECUTED)!;
      expect(match.focus.node).toEqual(dispatch(EXECUTED, n).node);
      expect(match.by).toBe('location');
      expect(match.coFocus.size).toBe(0);
    }
  });

  it('is followed as a co-focus whose ops have their own locations', () => {
    const two = matchFocus(CONCURRENT, focusOn(CONCURRENT, '%4#0'), EXECUTED)!;
    const first = { ...two, focus: dispatch(EXECUTED, 0) };
    for (const to of [LOOSE, CONCURRENT]) {
      const next = matchFocus(EXECUTED, first.focus, to, two.coFocus)!;
      expect(targets(to, next)).toEqual(['dispatch_0', 'dispatch_1']);
      expect(next.focus.node).toEqual(dispatch(to, 0).node);
    }
  });

  // What `canonicalize` makes of `(%x + 3) + 4`: it names the second add and the first constant.
  const ADDS = graph([
    'func.func @f(%x: i32, %y: i32) -> i32 {',
    '  %c3 = arith.constant 3 : i32 loc("m":2:9)',
    '  %c4 = arith.constant 4 : i32 loc("m":3:9)',
    '  %0 = arith.addi %x, %c3 : i32 loc("m":4:8)',
    '  %1 = arith.addi %0, %c4 : i32 loc("m":5:8)',
    '  %2 = arith.addi %1, %y : i32 loc("m":6:8)',
    '  return %2 : i32 loc("m":7:3)',
    '}',
  ]);
  const ADDED = graph([
    '#loc9 = loc(fused["m":5:8, "m":2:9])',
    'func.func @f(%x: i32, %y: i32) -> i32 {',
    '  %c7 = arith.constant 7 : i32 loc(#loc9)',
    '  %0 = arith.addi %x, %c7 : i32 loc(#loc9)',
    '  %1 = arith.addi %0, %y : i32 loc("m":6:8)',
    '  return %1 : i32 loc("m":7:3)',
    '}',
  ]);

  it('goes to what it was merged into, and back', () => {
    const match = matchFocus(ADDS, focusOn(ADDS, '%1'), ADDED)!;
    expect(match.by).toBe('fused');
    expect(focusName(match)).toBe('%0');
    expect(coFocusNames(ADDED, match)).toEqual(['%c7', '%0']);
    const back = matchFocus(ADDED, match.focus, ADDS, match.coFocus)!;
    expect(coFocusNames(ADDS, back)).toEqual(['%c3', '%1']);
    expect(focusName(back)).toBe('%1');
    expect(focusName(matchFocus(ADDS, back.focus, ADDED, back.coFocus))).toBe('%0');
    // The location doesn't name the first add: only its op name is left to go by.
    expect(matchFocus(ADDS, focusOn(ADDS, '%0'), ADDED)?.by).toBe('position');
    expect(focusName(matchFocus(ADDS, focusOn(ADDS, '%2'), ADDED))).toBe('%1');
  });

  it('is not matched by an op that shares only some of its locations, or in another function', () => {
    const before = graph(['%0 = a.x loc(fused["m":1:1, "m":2:2])']);
    const after = graph(['%0 = b.y loc(fused["m":2:2, "m":3:3])']);
    expect(matchFocus(before, focusOn(before, '%0'), after)).toBeUndefined();
    const inF = (name: string, op: string) => graph([`func.func @${name}() {`, `  ${op}`, '}']);
    const op = inF('f', '%0 = a.x loc("m":1:1)');
    const merged = '%0 = b.y loc(fused["m":1:1, "m":2:2])';
    expect(matchFocus(op, focusOn(op, '%0'), inF('f', merged))?.by).toBe('fused');
    expect(matchFocus(op, focusOn(op, '%0'), inF('g', merged))).toBeUndefined();
  });

  it('is found around its own body, which keeps its locations', () => {
    const generic = (result: string, locs: string[], loc: string) => [
      `  ${result} = linalg.generic ins(%x : f32) outs(%x : f32) {`,
      '  ^bb0(%in: f32, %out: f32):',
      ...locs.map((l, i) => `    %m${i} = arith.mulf %in, %in : f32 loc(${l})`),
      `  } loc(${loc})`,
    ];
    const wrap = (lines: string[]) =>
      graph(['func.func @f(%x: f32) {', ...lines, '  my.use %b : f32', '}']);
    const before = wrap([
      ...generic('%a', ['"m":1:1'], '"m":1:1'),
      ...generic('%b', ['"m":2:2'], '"m":2:2'),
    ]);
    const after = wrap(generic('%b', ['"m":1:1', '"m":2:2'], 'fused["m":1:1, "m":2:2]'));
    expect(focusName(matchFocus(before, focusOn(before, '%a'), after))).toBe('%b');
    expect(coFocusNames(before, matchFocus(after, focusOn(after, '%b'), before))).toEqual([
      '%a',
      '%b',
    ]);
    expect(focusName(matchFocus(after, focusOn(after, '%m1'), before))).toBe('%m0');
  });
});

describe('the co-focus in a view', () => {
  const match = matchFocus(BEFORE, focusOn(BEFORE, '%2'), SPLIT)!;
  const state: NavState = { ...initialState(SPLIT, match.focus), coFocus: match.coFocus };
  const target = (name: string) => ({
    node: focusOn(SPLIT, name).node,
    value: undefined,
    operand: undefined,
  });
  const shows = (s: NavState, name: string) =>
    visibleNodes(SPLIT, s).has(nodeKey(target(name).node));

  it('is shown, and marked in the editor and the graph', () => {
    expect([...match.coFocus.keys()].every((key) => visibleNodes(SPLIT, state).has(key))).toBe(
      true,
    );
    const { lines, rendered } = layoutView(SPLIT, state);
    const styles = lineStyles(SPLIT, state, lines, rendered);
    const marked = [...styles.coFocus]
      .map((line) => sourceAt(rendered, line)!)
      .sort((a, b) => a - b);
    expect(marked).toEqual([...match.coFocus.values()].map(nodeLine));
    const coFocus = graphModel(SPLIT, state).nodes.filter((n) => n.coFocus);
    expect(coFocus.map((n) => n.id).sort()).toEqual([...match.coFocus.keys()].sort());
    const fill = { kind: 'op', op: SPLIT.structure.ops.find((o) => o.name === 'linalg.fill')! };
    expect(reachedPath(SPLIT, state, fill as Node).map((s) => s.direction)).toEqual(['coFocus']);
  });

  it('does not make the next pass show more levels', () => {
    expect(shownLevels(SPLIT, state)).toEqual({ producers: 1, consumers: 1 });
  });

  it('stays while the focus is in it', () => {
    const inside = focusHere(SPLIT, state, focusOn(SPLIT, '%2'));
    expect(inside.coFocus).toBe(state.coFocus);
    const outside = focusHere(SPLIT, state, focusOn(SPLIT, '%s'));
    expect(outside.coFocus.size).toBe(0);
    // What was shown stays shown, as on any change of focus.
    expect(shows(outside, '%4')).toBe(true);
    expect(resetView(SPLIT, inside).coFocus.size).toBe(8);
  });

  it('goes with Show Only Focus and Unfocus, and its ops can be hidden', () => {
    expect(visibleNodes(SPLIT, focusOnly(state)).size).toBe(1);
    const unfocused = unfocus(SPLIT, state);
    expect(unfocused.coFocus.size).toBe(0);
    expect(shows(unfocused, '%4')).toBe(true);
    expect(shows(hideNode(SPLIT, state, target('%4')), '%4')).toBe(false);
  });

  it('outlives a window reload and a source edit', () => {
    const saved = JSON.parse(JSON.stringify(saveState(SPLIT, state))) as unknown;
    expect(sameState(loadState(SPLIT, saved)!, state)).toBe(true);
    expect(sameState({ ...state, coFocus: new Map() }, state)).toBe(false);
    const { lines } = SPLIT.structure.scanned;
    const edited = graph(['', ...lines]);
    const moved = rebaseState(SPLIT, edited, state)!;
    expect([...moved.coFocus.values()].map(nodeLine)).toEqual(
      [...state.coFocus.values()].map((n) => nodeLine(n) + 1),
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
