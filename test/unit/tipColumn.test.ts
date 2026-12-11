import { describe, expect, it } from 'vitest';
import { tipColumn } from '../../src/core/nav/tipColumn';

describe('tipColumn', () => {
  it('puts tips after the symbol the arguments belong to', () => {
    const text = 'util.func public @matmul(%arg0: f32, %arg1: f32) {';
    expect(tipColumn(text, text.indexOf('%arg0'))).toBe(text.indexOf('('));
  });

  it('takes the symbol closest before the arguments, quoted ones too', () => {
    const text = 'func.func @"my f"(%a: f32) attributes {x = @g} {';
    expect(tipColumn(text, text.indexOf('%a'))).toBe(text.indexOf('('));
  });

  it('puts tips at the start of the text when no symbol comes first', () => {
    expect(tipColumn('      (%arg2: f32, %arg3: f32) {', 7)).toBe(6);
    expect(tipColumn('  ^bb0(%in: f32, %out: f32):', 7)).toBe(2);
  });
});
