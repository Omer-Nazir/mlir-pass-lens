import { describe, expect, it } from 'vitest';
import { pngScale } from '../../src/webview/pngScale';

describe('pngScale', () => {
  it('doubles a graph of ordinary size', () => {
    expect(pngScale(1200, 800)).toBe(2);
  });

  it('stays within a canvas side and area, shrinking if it must', () => {
    expect(pngScale(12000, 400) * 12000).toBeLessThanOrEqual(16384);
    const big = pngScale(20000, 20000);
    expect(big).toBeLessThan(1);
    expect(20000 * big * 20000 * big).toBeLessThanOrEqual(100_000_000 + 1);
  });

  it('never fails on an empty drawing', () => {
    expect(pngScale(0, 0)).toBe(2);
  });
});
