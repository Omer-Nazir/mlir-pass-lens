import { describe, expect, it } from 'vitest';
import { fingerprintText } from '../../src/core/dump/fingerprint';
import {
  columnWithoutLocations,
  hasLocations,
  isLocDefinition,
  locationSpans,
  stripLocations,
  stripLocationsFromText,
} from '../../src/core/dump/locations';

describe('stripLocations', () => {
  it('removes loc(...) with nested parens and strings', () => {
    expect(stripLocations('  %0 = arith.addf %a, %b : f32 loc(#loc3)')).toBe(
      '  %0 = arith.addf %a, %b : f32',
    );
    expect(stripLocations('func.func @f(%x: f32 loc("a(b.mlir":1:2)) {')).toBe(
      'func.func @f(%x: f32) {',
    );
    expect(stripLocations('x loc(callsite(loc("f":1:1) at loc("g":2:2)))')).toBe('x');
  });
  it('leaves identifiers containing loc( alone', () => {
    expect(stripLocations('%0 = my.alloc(%a)')).toBe('%0 = my.alloc(%a)');
    expect(stripLocations('%0 = memref.alloc() : memref<f32>')).toBe(
      '%0 = memref.alloc() : memref<f32>',
    );
  });
  it('recognises #loc definitions', () => {
    expect(isLocDefinition('#loc = loc("x.mlir":1:1)')).toBe(true);
    expect(isLocDefinition('#loc12 = loc(fused[#loc1, #loc2])')).toBe(true);
    expect(isLocDefinition('#map = affine_map<(d0) -> (d0)>')).toBe(false);
  });
  it('strips whole texts and detects locations', () => {
    const text = '#loc = loc("x":1:1)\n%0 = foo.bar loc(#loc)\n';
    expect(stripLocationsFromText(text)).toBe('%0 = foo.bar\n');
    expect(hasLocations(text)).toBe(true);
    expect(hasLocations('%0 = memref.alloc()\n')).toBe(false);
  });
});

describe('locationSpans', () => {
  it('gives every loc(...) of a line with the space before it', () => {
    const line = '^bb0(%a: f32 loc("x(":1:1), %b: f32 loc(callsite(#loc1 at #loc2))):';
    const spans = locationSpans(line);
    expect(spans.map(({ start, end }) => line.slice(start, end))).toEqual([
      ' loc("x(":1:1)',
      ' loc(callsite(#loc1 at #loc2))',
    ]);
  });
  it('finds none in names ending in loc, or without a closing paren', () => {
    expect(locationSpans('%0 = memref.alloc() : memref<f32>')).toEqual([]);
    expect(locationSpans('%0 = foo.bar loc(fused[')).toEqual([]);
  });
});

describe('fingerprintText', () => {
  it('ignores trailing whitespace and locations', () => {
    const a = '#loc = loc("x":1:1)\nmodule {\n  %0 = foo.bar loc(#loc)\n}\n';
    const b = 'module {   \n  %0 = foo.bar loc(#loc9)\r\n}\n#loc9 = loc("y":2:2)\n';
    expect(fingerprintText(a)).toBe(fingerprintText(b));
    expect(fingerprintText('module {\n}\n')).toBe(fingerprintText('module {\n}'));
  });
  it('ignores trailing blank lines but not blank lines inside', () => {
    expect(fingerprintText('module {\n}\n\n\n')).toBe(fingerprintText('module {\n}\n'));
    expect(fingerprintText('a\n  \nb\n')).toBe(fingerprintText('a\n\nb\n'));
    expect(fingerprintText('a\n\nb\n')).not.toBe(fingerprintText('a\nb\n'));
  });

  it('detects real changes', () => {
    expect(fingerprintText('%0 = foo.bar\n')).not.toBe(fingerprintText('%0 = foo.baz\n'));
    expect(fingerprintText('a\nb\n')).not.toBe(fingerprintText('ab\n'));
  });
});

describe('columnWithoutLocations', () => {
  it('moves a column back by the locations before it', () => {
    const line = '^bb0(%a: f32 loc(#loc1), %b: f32 loc("f":1:1)):';
    const stripped = stripLocations(line);
    for (const part of ['^bb0', '%a', ', %b', '%b', '):'])
      expect(columnWithoutLocations(line, line.indexOf(part))).toBe(stripped.indexOf(part));
    // Inside a location, or right after it.
    expect(columnWithoutLocations(line, line.indexOf('#loc1'))).toBe(stripped.indexOf(', %b'));
    expect(columnWithoutLocations(line, line.length)).toBe(stripped.length);
  });
});
