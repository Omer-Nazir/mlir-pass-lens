import { describe, expect, it } from 'vitest';
import { locationParts, OpLocations } from '../../src/core/dump/opLocation';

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

  it('takes an unknown location for none', () => {
    const unknown = new OpLocations([
      '#loc = loc(unknown)',
      '%0 = a.x loc(unknown)',
      '%1 = a.x loc(#loc)',
    ]);
    expect(unknown.of(1)).toBeUndefined();
    expect(unknown.of(2)).toBeUndefined();
  });

  it('finds none on a line without one, or past the text', () => {
    expect(locs.of(9)).toBeUndefined();
    expect(locs.of(10)).toBeUndefined();
    expect(locs.of(99)).toBeUndefined();
  });
});

describe('locationParts', () => {
  it('is the location itself, unless it is fused', () => {
    expect(locationParts('"a.mlir":1:2')).toEqual(['"a.mlir":1:2']);
    expect(locationParts('callsite("a":1:2 at "b":3:4)')).toEqual(['callsite("a":1:2 at "b":3:4)']);
    expect(locationParts('"fused[x]"')).toEqual(['"fused[x]"']);
  });

  it('splits a fused one, also nested, with metadata, or with commas in its parts', () => {
    expect(locationParts('fused["a":1:2, callsite("b":3:4 at "c":5:6), "a":1:2]')).toEqual([
      '"a":1:2',
      'callsite("b":3:4 at "c":5:6)',
    ]);
    expect(locationParts('fused[fused["a, b]":1:2, "c":3:4], "op"("d":5:6)]')).toEqual([
      '"a, b]":1:2',
      '"c":3:4',
      '"op"("d":5:6)',
    ]);
    expect(locationParts('fused<#di<x = "]>", f = () -> i32>>["a":1:2, "b":3:4]')).toEqual([
      '"a":1:2',
      '"b":3:4',
    ]);
  });

  it('leaves unknown ones out, and takes broken text as it is', () => {
    expect(locationParts('fused[unknown, "a":1:2]')).toEqual(['"a":1:2']);
    expect(locationParts('unknown')).toEqual([]);
    expect(locationParts('fused["a":1:2')).toEqual(['fused["a":1:2']);
    expect(locationParts('fused<')).toEqual(['fused<']);
  });
});
