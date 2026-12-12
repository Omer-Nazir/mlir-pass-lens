import { describe, expect, it } from 'vitest';
import { nodeCode } from '../../src/core/graph/nodeCode';
import type { Node } from '../../src/core/nav/dataflow';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  '#id = affine_map<(d0) -> (d0)>', // 0
  '#unused = affine_map<(d0) -> (0)>', // 1
  '#attrs = {maps = [#id]}', // 2
  'func.func @f(%a: tensor<4xf32>) -> tensor<4xf32> {', // 3
  '    %0 = linalg.generic {indexing_maps = [#id, #id], extra = #attrs} ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {', // 4
  '    ^bb0(%in: f32, %out: f32):', // 5
  '      linalg.yield %in : f32 loc(#loc3)', // 6
  '    } -> tensor<4xf32>', // 7
  '  return %0 : tensor<4xf32>', // 8
  '}', // 9
];
const graph = buildGraph(TEXT.join('\n'));
const opAt = (line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});

describe('nodeCode', () => {
  it('gives the op as written, body included, without locations or shared indentation', () => {
    const code = nodeCode(graph, 'op', opAt(4));
    expect(code.code.split('\n')).toEqual([
      '%0 = linalg.generic {indexing_maps = [#id, #id], extra = #attrs} ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {',
      '^bb0(%in: f32, %out: f32):',
      '  linalg.yield %in : f32',
      '} -> tensor<4xf32>',
    ]);
    expect(code.omitted).toBe(0);
  });

  it('adds the definitions of the aliases it names, and of the aliases those name', () => {
    expect(nodeCode(graph, 'op', opAt(4)).aliases.split('\n')).toEqual([
      '#id = affine_map<(d0) -> (d0)>',
      '#attrs = {maps = [#id]}',
    ]);
    expect(nodeCode(graph, 'op', opAt(8)).aliases).toBe('');
  });

  it('stops at the line limit and says how many lines are left out', () => {
    const code = nodeCode(graph, 'op', opAt(4), 2);
    expect(code.code.split('\n')).toHaveLength(2);
    expect(code.omitted).toBe(2);
  });

  it('gives the line declaring an argument', () => {
    const value = [...graph.blockArguments.values()].flat().find((v) => v.name === '%in')!;
    expect(nodeCode(graph, 'arg', { kind: 'argument', value }).code).toBe(
      '^bb0(%in: f32, %out: f32):',
    );
  });
});
