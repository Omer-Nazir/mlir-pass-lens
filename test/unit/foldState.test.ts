import { describe, expect, it } from 'vitest';
import { gapFolded } from '../../src/core/nav/foldState';

const gap = { line: 10, end: 20 };
const span = (start: number, end: number) => ({ start, end });

describe('gapFolded', () => {
  it('is open when any hidden line is on screen', () => {
    expect(gapFolded(gap, [span(0, 40)], 100)).toBe(false);
    expect(gapFolded(gap, [span(15, 40)], 100)).toBe(false);
    expect(gapFolded(gap, [span(20, 40)], 100)).toBe(false);
  });

  it('is folded when the lines on screen skip from its line to past its end', () => {
    expect(gapFolded(gap, [span(0, 10), span(21, 40)], 100)).toBe(true);
  });

  it('cannot tell when its line is the last one on screen', () => {
    expect(gapFolded(gap, [span(0, 10)], 100)).toBeUndefined();
  });

  it('is folded when its line is the last on screen and it runs to the end of the document', () => {
    expect(gapFolded({ line: 90, end: 100 }, [span(60, 90)], 100)).toBe(true);
  });

  it('cannot tell when it is off screen', () => {
    expect(gapFolded(gap, [span(30, 60)], 100)).toBeUndefined();
    expect(gapFolded(gap, [span(0, 5)], 100)).toBeUndefined();
    expect(gapFolded(gap, [span(0, 9), span(21, 40)], 100)).toBeUndefined();
  });

  it('reads a gap folded under the header line at the top', () => {
    expect(gapFolded({ line: 0, end: 3 }, [span(0, 0), span(4, 30)], 50)).toBe(true);
    expect(gapFolded({ line: 0, end: 3 }, [span(0, 30)], 50)).toBe(false);
  });
});
