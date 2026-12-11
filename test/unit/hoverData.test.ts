import { describe, expect, it } from 'vitest';
import { valueType } from '../../src/core/nav/valueType';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: tensor<4x8xf32, #enc>, %b: f32) -> f32 {', // 0
  '  %0 = arith.addf %b, %b : f32', // 1
  '  %1:2 = foo.split %a : tensor<4x8xf32, #enc> -> (tensor<4xf32>, tensor<8xf32>)', // 2
  '  %2 = arith.mulf %0, %0 : f32', // 3
  '  %3 = arith.negf %2 : f32', // 4
  '  return %3 : f32', // 5
  '}', // 6
];
const graph = buildGraph(TEXT.join('\n'));
const value = (name: string) => graph.values.find((v) => v.name === name)!;

describe('valueType', () => {
  it('reads argument and result types', () => {
    expect(valueType(graph, value('%a'))).toBe('tensor<4x8xf32, #enc>');
    expect(valueType(graph, value('%b'))).toBe('f32');
    expect(valueType(graph, value('%0'))).toBe('f32');
    expect(valueType(graph, value('%1#1'))).toBe('tensor<8xf32>');
  });
});
