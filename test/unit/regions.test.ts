import { describe, expect, it } from 'vitest';
import {
  applicableActions,
  canOpenRegion,
  closeRegion,
  expandProducers,
  focusHere,
  focusOfTarget,
  openRegion,
  resetView,
  targetAt,
  type Target,
} from '../../src/core/nav/actions';
import { computeRoles, type Node, nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { nodeTint } from '../../src/core/nav/nodeTint';
import {
  initialState,
  type NavState,
  reachedPath,
  sameState,
  visibleNodes,
} from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { graphModel } from '../../src/core/graph/graphModel';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'util.func public @f(%arg0: tensor<4xf32>) -> tensor<4xf32> {', // 0
  '  %0 = arith.negf %arg0 : tensor<4xf32>', // 1
  '  %1 = flow.dispatch.workgroups(%0) : (tensor<4xf32>) -> tensor<4xf32> =', // 2
  '      (%arg1: !t<readonly>, %arg2: !t<writeonly>) {', // 3
  '    %3 = dispatch.tensor.load %arg1 : !t<readonly> -> tensor<4xf32>', // 4
  '    %4 = linalg.generic ins(%3 : tensor<4xf32>) outs(%3 : tensor<4xf32>) {', // 5
  '    ^bb0(%in: f32, %out: f32):', // 6
  '      %5 = arith.addf %in, %out : f32', // 7
  '      linalg.yield %5 : f32', // 8
  '    } -> tensor<4xf32>', // 9
  '    dispatch.tensor.store %4, %arg2 : tensor<4xf32> -> !t<writeonly>', // 10
  '    flow.return', // 11
  '  }', // 12
  '  %2 = hal.tensor.export %1 : tensor<4xf32>', // 13
  '  util.return %2 : tensor<4xf32>', // 14
  '}', // 15
];
const graph = buildGraph(TEXT.join('\n'));
const opAt = (line: number): Node & { kind: 'op' } => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});
const on = (line: number): Target => ({ node: opAt(line), value: undefined, operand: undefined });
const start = (line: number, column = 3) => initialState(graph, focusAt(graph, line, column)!);
/** Visible nodes as `line` for ops and `line:name` for arguments, sorted. */
const shown = (g: SsaGraph, state: NavState) =>
  [...visibleNodes(g, state).values()]
    .map((n) => (n.kind === 'op' ? `${n.op.startLine}` : `${n.value.span.line}:${n.value.name}`))
    .sort();

describe('entering regions', () => {
  it('no longer makes a region argument a consumer of the operand it stands for', () => {
    const roles = computeRoles(graph, focusAt(graph, 4, 5)!.node); // %3
    const inArg = [...graph.blockArguments.values()].flat().find((v) => v.name === '%in')!;
    expect(roles.get(nodeKey({ kind: 'argument', value: inArg }))).toBeUndefined();
    expect(roles.get(nodeKey(opAt(5)))).toBe('consumer');
  });

  it('shows the body of an opened region, not the bodies nested in it', () => {
    const state = start(1); // %0: the dispatch is a consumer
    expect(shown(graph, state)).toEqual(['0:%arg0', '1', '2']);
    const open = openRegion(state, on(2));
    expect(shown(graph, open)).toEqual(
      ['0:%arg0', '1', '2', '3:%arg1', '3:%arg2', '4', '5', '10', '11'].sort(),
    );
    const nested = openRegion(open, on(5));
    expect(shown(graph, nested)).toEqual(
      [
        ...['0:%arg0', '1', '2', '3:%arg1', '3:%arg2', '4', '5', '10', '11'],
        ...['6:%in', '6:%out', '7', '8'],
      ].sort(),
    );
    expect(sameState(closeRegion(open, on(2)), state)).toBe(true);
  });

  it('says how a body node was reached', () => {
    const open = openRegion(start(1), on(2));
    expect(reachedPath(graph, open, opAt(10)).map((s) => s.direction)).toEqual([
      'consumer',
      'region',
    ]);
  });

  const argAt = (name: string): Node => ({
    kind: 'argument',
    value: [...graph.blockArguments.values()].flat().find((v) => v.name === name)!,
  });

  it("numbers a consumer region's body from where the value comes in, nested regions too", () => {
    const open = openRegion(openRegion(start(1), on(2)), on(5));
    const tint = (node: Node) => nodeTint(graph, open, node);
    expect(tint(opAt(2))).toEqual({ role: 'consumer', level: 1 });
    expect(tint(argAt('%arg1'))).toEqual({ role: 'consumer', level: 1, steps: [1] });
    expect(tint(opAt(4)).steps).toEqual([2]); // load
    expect(tint(opAt(5)).steps).toEqual([3]); // generic
    expect(tint(opAt(10)).steps).toEqual([4]); // store
    expect(tint(argAt('%in')).steps).toEqual([3, 1]);
    expect(tint(opAt(7)).steps).toEqual([3, 2]); // addf
    expect(tint(opAt(8)).steps).toEqual([3, 3]); // yield
    const model = graphModel(graph, open);
    const store = model.nodes.find((n) => n.id === nodeKey(opAt(10)))!;
    expect([store.role, store.level, store.steps, store.parent]).toEqual([
      'consumer',
      1,
      [4],
      nodeKey(opAt(2)),
    ]);
  });

  it('leaves body nodes off the path unmarked', () => {
    const open = openRegion(start(1), on(2));
    expect(nodeTint(graph, open, opAt(11)).role).toBe('plain'); // flow.return
    expect(nodeTint(graph, open, argAt('%arg2')).role).toBe('plain'); // nothing flows in
  });

  it('marks a body node off the path once an expansion reaches it', () => {
    const open = openRegion(start(1), on(2));
    const expanded = expandProducers(graph, open, on(10)); // the store's producers
    expect(nodeTint(graph, expanded, argAt('%arg2'))).toEqual({
      role: 'related',
      level: undefined,
    });
    expect(nodeTint(graph, expanded, opAt(11)).role).toBe('plain');
  });

  it("numbers a producer region's body back from where its result leaves", () => {
    const open = openRegion(start(13), on(2)); // %2: the dispatch is a producer
    const tint = (node: Node) => nodeTint(graph, open, node);
    expect(tint(opAt(2))).toEqual({ role: 'producer', level: 1 });
    expect(tint(opAt(10))).toEqual({ role: 'producer', level: 1, steps: [1] }); // store
    expect(tint(opAt(5)).steps).toEqual([2]); // generic
    expect(tint(opAt(4)).steps).toEqual([3]); // load
    expect(tint(argAt('%arg1')).steps).toEqual([4]);
    expect(tint(opAt(11)).role).toBe('plain');
  });

  it('keeps a body node with a role of its own in that role', () => {
    // From inside the dispatch, the store is a consumer of %3 in its own right.
    const inside = openRegion(start(4, 5), on(5));
    expect(nodeTint(graph, inside, opAt(10)).level).toBe(2);
  });

  it('offers Open only on region ops with a body that are closed and not around the focus', () => {
    const state = start(4, 5); // %3, inside the dispatch
    expect(canOpenRegion(state, opAt(2))).toBe(false); // around the focus
    expect(canOpenRegion(state, opAt(5))).toBe(true);
    expect(canOpenRegion(state, opAt(10))).toBe(false); // no regions
    const open = openRegion(state, on(5));
    expect(canOpenRegion(open, opAt(5))).toBe(false);
    expect(applicableActions(graph, open, on(5))).toMatchObject({
      openRegion: false,
      closeRegion: true,
    });
    expect(openRegion(state, on(2))).toBe(state);
  });

  it('keeps opened regions through edits and Focus Here, and drops them on Reset View', () => {
    const open = openRegion(start(1), on(2));
    const edited = buildGraph(['// edited', ...TEXT].join('\n'));
    const moved = rebaseState(graph, edited, open)!;
    expect(moved.opened.size).toBe(1);
    expect(visibleNodes(edited, moved).size).toBe(visibleNodes(graph, open).size);

    const refocused = focusHere(graph, open, focusOfTarget(graph, targetAt(graph, 13, 3)!));
    expect([...refocused.opened.keys()]).toEqual([nodeKey(opAt(2))]);
    expect(resetView(graph, open).opened.size).toBe(0);
  });

  it('drops an opened region that Focus Here no longer reaches', () => {
    const open = openRegion(start(1), on(2));
    const away = focusHere(graph, open, focusOfTarget(graph, targetAt(graph, 0, 26)!)); // %arg0
    expect(visibleNodes(graph, away).has(nodeKey(opAt(2)))).toBe(false);
    expect(away.opened.size).toBe(0);
  });
});
