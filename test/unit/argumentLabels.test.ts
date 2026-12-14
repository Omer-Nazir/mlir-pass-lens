import { describe, expect, it } from 'vitest';
import { argumentLabels } from '../../src/core/nav/argumentLabels';
import { buildGraph } from '../../src/core/ssa/graph';

const labelsOf = (...lines: string[]) =>
  argumentLabels(buildGraph(lines.join('\n'))).map((l) => [l.line, l.column, l.text]);

describe('argumentLabels', () => {
  it('labels ins then outs arguments with (out) on outs, after each type', () => {
    const header = '%g = linalg.generic ins(%3, %5 : f32, f32) outs(%4 : f32) {';
    const label = '^bb0(%in: f32, %in_0: f32, %out: f32):';
    expect(labelsOf(header, label, '  linalg.yield %in : f32', '}')).toEqual([
      [1, label.indexOf(', %in_0'), '← %3'],
      [1, label.indexOf(', %out'), '← %5'],
      [1, label.indexOf('):'), '← %4 (out)'],
    ]);
  });

  it('gives each label the column of its argument', () => {
    const label = '^bb0(%in: f32, %out: f32):';
    const labels = argumentLabels(
      buildGraph(['%g = linalg.generic ins(%3 : f32) outs(%4 : f32) {', label, '}'].join('\n')),
    );
    expect(labels.map((l) => l.argument)).toEqual([label.indexOf('%in'), label.indexOf('%out')]);
  });

  it('finds the end of types that contain commas', () => {
    const label = '^bb0(%in: tensor<4x8xf32, #enc>, %out: memref<?xf32, strided<[1]>>):';
    const labels = labelsOf(
      '%g = linalg.generic ins(%a : tensor<4x8xf32, #enc>) outs(%b : memref<?xf32, strided<[1]>>) {',
      label,
      '}',
    );
    expect(labels.map((l) => l[1])).toEqual([label.indexOf(', %out'), label.indexOf('):')]);
  });

  it('gives no labels to iter_args bindings or mismatched counts', () => {
    expect(labelsOf('%r = scf.for %i = %a to %b step %c iter_args(%x = %y) -> f32 {', '}')).toEqual(
      [],
    );
    expect(
      labelsOf('%g = linalg.generic ins(%a : f32) outs(%b : f32) {', '^bb0(%x: f32):', '}'),
    ).toEqual([]);
  });
});
