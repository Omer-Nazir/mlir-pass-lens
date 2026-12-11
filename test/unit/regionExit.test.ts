import { describe, expect, it } from 'vitest';
import {
  collapseConsumers,
  expandConsumers,
  expandLevels,
  isExpanded,
  targetAt,
} from '../../src/core/nav/actions';
import { computeLevels, computeRoles, nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { isChainEnd } from '../../src/core/nav/lineStyles';
import { initialState, reachedPath, visibleNodes } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { graphModel } from '../../src/core/graph/graphModel';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { regionExit } from '../../src/core/ssa/regionExit';

const GENERIC = [
  'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
  '  %x = arith.negf %a : f32', // 1
  '  %y = linalg.generic ins(%x : f32) outs(%b : f32) {', // 2
  '  ^bb0(%in: f32, %out: f32):', // 3
  '    %s = arith.addf %in, %out : f32', // 4
  '    linalg.yield %s : f32', // 5
  '  } -> f32', // 6
  '  %z = arith.mulf %y, %y : f32', // 7
  '  return %z : f32', // 8
  '}', // 9
];

const exitAt = (graph: SsaGraph, line: number) => {
  const op = graph.structure.ops.find((o) => o.startLine === line)!;
  const exit = regionExit(graph, op);
  return exit && { owner: exit.owner.startLine, results: exit.results.map((r) => r.name) };
};

describe('regionExit', () => {
  it('hands a terminator operand to the owner result in the same position', () => {
    const graph = buildGraph(GENERIC.join('\n'));
    expect(exitAt(graph, 5)).toEqual({ owner: 2, results: ['%y'] });
    expect(exitAt(graph, 4)).toBeUndefined(); // not the last op
    expect(exitAt(graph, 8)).toBeUndefined(); // the function has no results
  });

  it('counts every branch of a multi-region op', () => {
    const graph = buildGraph(
      [
        '%r:2 = scf.if %c -> (f32, f32) {', // 0
        '  scf.yield %p, %q : f32, f32', // 1
        '} else {', // 2
        '  scf.yield %q, %p : f32, f32', // 3
        '}', // 4
      ].join('\n'),
    );
    expect(exitAt(graph, 1)).toEqual({ owner: 0, results: ['%r#0', '%r#1'] });
    expect(exitAt(graph, 3)).toEqual({ owner: 0, results: ['%r#0', '%r#1'] });
  });

  it('leaves out terminators whose operands do not match the results one to one', () => {
    const graph = buildGraph(
      [
        '%w = scf.while (%i = %n) : (i32) -> i32 {', // 0
        '  scf.condition(%cond) %i : i32', // 1
        '} do {', // 2
        '^bb0(%j: i32):', // 3
        '  scf.yield %j, %j : i32, i32', // 4
        '}', // 5
      ].join('\n'),
    );
    expect(exitAt(graph, 1)).toBeUndefined();
    expect(exitAt(graph, 4)).toBeUndefined();
  });

  it('leaves out regions of several blocks, which end in branches', () => {
    const graph = buildGraph(
      [
        '%r = scf.execute_region -> f32 {', // 0
        '  cf.br ^bb1(%p : f32)', // 1
        '^bb1(%v: f32):', // 2
        '  scf.yield %v : f32', // 3
        '}', // 4
      ].join('\n'),
    );
    expect(exitAt(graph, 1)).toBeUndefined();
    expect(exitAt(graph, 3)).toBeUndefined();
  });
});

describe('leaving a region', () => {
  const graph = buildGraph(GENERIC.join('\n'));
  const inside = () => initialState(graph, focusAt(graph, 4, 5)!); // %s

  it('makes the owner a consumer one level after the terminator, and its users the next', () => {
    const focus = focusAt(graph, 4, 5)!.node;
    const roles = computeRoles(graph, focus);
    const levels = computeLevels(graph, focus);
    const byLine = (line: number) => {
      const op = graph.structure.ops.find((o) => o.startLine === line)!;
      const key = nodeKey({ kind: 'op', op });
      return [roles.get(key), levels.get(key)];
    };
    expect(byLine(5)).toEqual(['consumer', 1]);
    expect(byLine(2)).toEqual(['consumer', 2]);
    expect(byLine(7)).toEqual(['consumer', 3]);
  });

  it('gives the terminator a way on instead of a chain end', () => {
    const yieldOp = graph.structure.ops.find((o) => o.startLine === 5)!;
    expect(isChainEnd(graph, { kind: 'op', op: yieldOp }, 'consumer')).toBe(false);
  });

  it('walks out through the terminator with All levels', () => {
    const all = expandLevels(graph, inside(), inside().focus.node, 'consumers', 'all');
    const lines = [...visibleNodes(graph, all).values()]
      .map((n) => (n.kind === 'op' ? n.op.startLine : n.value.span.line))
      .sort((a, b) => a - b);
    expect(lines).toEqual([2, 3, 3, 4, 5, 7, 8]); // %in and %out: the focus's producers
    const owner = [...visibleNodes(graph, all).values()].find(
      (n) => n.kind === 'op' && n.op.startLine === 2,
    )!;
    expect(reachedPath(graph, all, owner).map((s) => s.direction)).toEqual([
      'consumer',
      'consumer',
    ]);
  });

  it('expands and collapses the way out from the terminator or its operand', () => {
    const state = inside();
    const onYield = targetAt(graph, 5, 4)!;
    const onOperand = targetAt(graph, 5, 17)!;
    expect(onOperand.operand).toBeDefined();
    for (const target of [onYield, onOperand]) {
      const open = expandConsumers(graph, state, target);
      expect([...open.points.keys()]).toContain(
        `X:${onYield.node.kind === 'op' && onYield.node.op.id}`,
      );
      expect(isExpanded(graph, open, onYield.node, 'consumers')).toBe(true);
      const closed = collapseConsumers(graph, open, target);
      expect(isExpanded(graph, closed, onYield.node, 'consumers')).toBe(false);
    }
  });

  it('keeps the way out when the text is edited', () => {
    const state = expandConsumers(graph, inside(), targetAt(graph, 5, 4)!);
    const edited = buildGraph(['// edited', ...GENERIC].join('\n'));
    const moved = rebaseState(graph, edited, state)!;
    expect([...moved.points.keys()].some((k) => k.startsWith('X:'))).toBe(true);
    expect(visibleNodes(edited, moved).size).toBe(visibleNodes(graph, state).size);
  });

  it('draws the way out as an exit edge named after the result', () => {
    const all = expandLevels(graph, inside(), inside().focus.node, 'consumers', 'all');
    const model = graphModel(graph, all);
    const label = new Map(model.nodes.map((n) => [n.id, n.label]));
    expect(
      model.edges
        .filter((e) => e.kind === 'exit')
        .map((e) => `${label.get(e.source)} -> ${label.get(e.target)} ${e.value}`),
    ).toEqual(['linalg.yield -> %y = linalg.generic %y']);
  });
});
