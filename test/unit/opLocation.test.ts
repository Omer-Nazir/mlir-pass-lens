import { describe, expect, it } from 'vitest';
import { OpLocations } from '../../src/core/dump/opLocation';

describe('OpLocations', () => {
  const lines = [
    '#loc1 = loc("m.mlir":4:16)',
    '#loc2 = loc("m.mlir":5:3)',
    '#loc3 = loc(fused[#loc1, #loc2])',
    'func.func @f(%a: f32 loc("m.mlir":1:1)) {',
    '  %0 = arith.addf %a, %a : f32 loc(#loc1)',
    '  %1 = arith.mulf %0, %0 : f32 loc("m.mlir":9:2)',
    '  %2 = scf.execute_region -> f32 {',
    '    scf.yield %1 : f32 loc(#loc2)',
    '  } loc(#loc3)',
    '  %3 = arith.negf %2 : f32',
    '  %4 = my.op() {name = "myloc(x)"} : f32',
    '}',
  ];
  const locs = new OpLocations(lines);

  it('reads an inline location or resolves an alias', () => {
    expect(locs.of(4)).toBe('"m.mlir":4:16');
    expect(locs.of(5)).toBe('"m.mlir":9:2');
  });

  it("reads a region op's location after its closing brace, resolving nested aliases", () => {
    expect(locs.of(8)).toBe('fused["m.mlir":4:16, "m.mlir":5:3]');
  });

  it('finds none on a line without one, or past the text', () => {
    expect(locs.of(9)).toBeUndefined();
    expect(locs.of(10)).toBeUndefined();
    expect(locs.of(99)).toBeUndefined();
  });
});
