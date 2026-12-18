import { describe, expect, it } from 'vitest';
import { branchesOf, trunkKind } from '../../src/webview/branches';

/** Points written `x,y x,y`. */
const line = (text: string) =>
  text.split(' ').map((p) => {
    const [x, y] = p.split(',').map(Number);
    return { x: x!, y: y! };
  });
const of = (...lines: string[]) => branchesOf(new Map(lines.map((l, i) => [i, line(l)])));

describe('branchesOf', () => {
  it('leaves a single line as it is', () => {
    const { trunks, splits, ends } = of('0,0 0,10 5,10 5,20');
    expect(trunks).toEqual([]);
    expect(splits).toEqual([]);
    expect(ends.get(0)).toEqual({ points: line('0,0 0,10 5,10 5,20'), branch: 0 });
  });

  it('parts two lines where one turns and the other goes on', () => {
    const { trunks, splits, ends } = of('0,0 0,10 5,10 5,20', '0,0 0,30');
    expect(trunks).toEqual([{ points: line('0,0 0,10'), edges: [0, 1] }]);
    expect(splits).toEqual([{ at: { x: 0, y: 10 }, edges: [0, 1] }]);
    expect(ends.get(0)).toEqual({ points: line('0,0 0,10 5,10 5,20'), branch: 1 });
    // The one that goes straight on gets a point there.
    expect(ends.get(1)).toEqual({ points: line('0,0 0,10 0,30'), branch: 1 });
  });

  it('parts three lines at two dots, each piece shared drawn once', () => {
    const { trunks, splits, ends } = of(
      '0,0 0,10 -5,10 -5,20',
      '0,0 0,10 5,10 5,40',
      '0,0 0,10 5,10 5,30 9,30 9,40',
    );
    expect(trunks).toEqual([
      { points: line('0,0 0,10'), edges: [0, 1, 2] },
      { points: line('0,10 5,10 5,30'), edges: [1, 2] },
    ]);
    expect(splits).toEqual([
      { at: { x: 0, y: 10 }, edges: [0, 1, 2] },
      { at: { x: 5, y: 30 }, edges: [1, 2] },
    ]);
    const own = [...ends.values()].map(({ points, branch }) => points.slice(branch));
    expect(own).toEqual([line('0,10 -5,10 -5,20'), line('5,30 5,40'), line('5,30 9,30 9,40')]);
  });

  it('takes places a hair apart for the same, and passes points a line does not turn at', () => {
    const { splits, trunks } = of('0,0 0,5 0,10.2 5,10.2', '0,0 0,10 -5,10');
    expect(splits).toHaveLength(1);
    expect(splits[0]!.at.y).toBeCloseTo(10, 0);
    expect(trunks[0]!.points[0]).toEqual({ x: 0, y: 0 });
  });

  it('finds no dot where lines run together to their end', () => {
    const { trunks, splits, ends } = of('0,0 0,10 5,10', '0,0 0,10 5,10');
    expect([trunks, splits]).toEqual([[], []]);
    expect(ends.get(1)!.branch).toBe(0);
  });
});

describe('trunkKind', () => {
  it('is dashed or dotted only when every branch is', () => {
    expect(trunkKind(['capture', 'capture'])).toBe('capture');
    expect(trunkKind(['carry', 'carry'])).toBe('carry');
    expect(trunkKind(['exit', 'binding'])).toBe('use');
    expect(trunkKind(['binding', 'use'])).toBe('use');
    expect(trunkKind(['capture', 'binding'])).toBe('use');
  });

  it('is solid for an exit that shares its line with a carried value', () => {
    expect(trunkKind(['exit', 'carry'])).toBe('use');
    expect(trunkKind(['carry', 'exit'])).toBe('use');
  });

  it('is solid for a memref out of a region that shares its line with the next iteration', () => {
    expect(trunkKind(['leave', 'next'])).toBe('use');
    expect(trunkKind(['next', 'leave'])).toBe('use');
    expect(trunkKind(['carry', 'leave'])).toBe('use');
    expect(trunkKind(['next', 'carry'])).toBe('next');
  });

  it('is drawn as the other lines where a change to a memref shares it', () => {
    expect(trunkKind(['memory', 'next'])).toBe('next');
    expect(trunkKind(['use', 'memory'])).toBe('use');
    expect(trunkKind(['memory', 'memory'])).toBe('memory');
  });
});
