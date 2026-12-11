import { describe, expect, it } from 'vitest';
import { badgeColumn } from '../../src/core/nav/badgeColumn';

describe('badgeColumn', () => {
  it('is the last column of the indentation', () => {
    expect(badgeColumn('    %0 = arith.addf %a, %b : f32')).toBe(3);
    expect(badgeColumn(' %0 = x')).toBe(0);
  });

  it('is undefined on an unindented or blank line', () => {
    expect(badgeColumn('func.func @f() {')).toBeUndefined();
    expect(badgeColumn('    ')).toBeUndefined();
    expect(badgeColumn('')).toBeUndefined();
  });
});
