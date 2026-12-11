import { describe, expect, it } from 'vitest';
import type { Node } from '../../src/core/nav/dataflow';
import { MAX_OP_LINES, nodeCode } from '../../src/core/nav/nodeCode';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  '#map = affine_map<(d0) -> (d0)>', // 0
  '#enc = #iree.encoding<maps = [#map]>', // 1
  '#unused = affine_map<() -> ()>', // 2
  'func.func @f(%a: tensor<4xf32, #enc>, %b: tensor<4xf32>) -> tensor<4xf32> {', // 3
  '  %scale = arith.constant 2.0 : f32', // 4
  '  %g = linalg.generic {indexing_maps = [#map, #map]} ins(%a : tensor<4xf32>) outs(%b : tensor<4xf32>) {', // 5
  '  ^bb0(%in: f32, %out: f32):', // 6
  '    %x = arith.addf %in, %in : f32', // 7
  '    linalg.yield %x : f32', // 8
  '  } -> tensor<4xf32>', // 9
  '  return %g : tensor<4xf32>', // 10
  '}', // 11
];

function opAt(text: string[], line: number): { graph: ReturnType<typeof buildGraph>; node: Node } {
  const graph = buildGraph(text.join('\n'));
  const op = graph.structure.ops.find((o) => o.startLine === line)!;
  return { graph, node: { kind: 'op', op } };
}

describe('nodeCode', () => {
  it('shows an op whole, dedented, after the aliases it uses', () => {
    const { graph, node } = opAt(TEXT, 5);
    expect(nodeCode(graph, node).split('\n')).toEqual([
      '#map = affine_map<(d0) -> (d0)>',
      '',
      '%g = linalg.generic {indexing_maps = [#map, #map]} ins(%a : tensor<4xf32>) outs(%b : tensor<4xf32>) {',
      '^bb0(%in: f32, %out: f32):',
      '  %x = arith.addf %in, %in : f32',
      '  linalg.yield %x : f32',
      '} -> tensor<4xf32>',
    ]);
  });

  it('follows aliases through other aliases, and leaves them out when none is used', () => {
    const { graph, node } = opAt(TEXT, 3);
    expect(nodeCode(graph, node).split('\n').slice(0, 3)).toEqual([
      '#map = affine_map<(d0) -> (d0)>',
      '#enc = #iree.encoding<maps = [#map]>',
      '',
    ]);
    const plain = opAt(TEXT, 7);
    expect(nodeCode(plain.graph, plain.node)).toBe('%x = arith.addf %in, %in : f32');
  });

  it('leaves out the body of a long region op, saying how many lines', () => {
    const body = Array.from(
      { length: MAX_OP_LINES },
      (_, i) => `    %v${i} = arith.negf %in : f32`,
    );
    const long = [
      'func.func @f(%a: tensor<4xf32>) -> tensor<4xf32> {',
      '  %g = linalg.generic ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {',
      '  ^bb0(%in: f32, %out: f32):',
      ...body,
      '    linalg.yield %in : f32',
      '  } -> tensor<4xf32>',
      '  return %g : tensor<4xf32>',
      '}',
    ];
    const { graph, node } = opAt(long, 1);
    expect(nodeCode(graph, node).split('\n')).toEqual([
      '%g = linalg.generic ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {',
      `// … ${MAX_OP_LINES + 2} lines`,
      '} -> tensor<4xf32>',
    ]);
  });

  it("shows an argument under its op's header", () => {
    const graph = buildGraph(TEXT.join('\n'));
    const value = graph.values.find((v) => v.name === '%in')!;
    expect(nodeCode(graph, { kind: 'argument', value }).split('\n')).toEqual([
      '#map = affine_map<(d0) -> (d0)>',
      '',
      '%g = linalg.generic {indexing_maps = [#map, #map]} ins(%a : tensor<4xf32>) outs(%b : tensor<4xf32>) {',
      '^bb0(%in: f32, %out: f32):',
    ]);
  });
});
