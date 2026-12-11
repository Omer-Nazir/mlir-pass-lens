import { describe, expect, it } from 'vitest';
import { planFolds } from '../../src/core/nav/foldPlan';

const f = (line: number, end: number) => ({ line, end });

describe('planFolds', () => {
  it('splits a gap by creating its parts, which replace it on the shared line', () => {
    expect(planFolds([f(10, 50)], [], [f(10, 29), f(30, 50)])).toEqual({
      create: [f(10, 29), f(30, 50)],
      unfold: [],
      stale: [],
    });
  });

  it('merges gaps by creating the wide one, then unfolding the one nested in it', () => {
    expect(planFolds([f(10, 29), f(30, 50)], [], [f(10, 50)])).toEqual({
      create: [f(10, 50)],
      unfold: [f(30, 50)],
      stale: [],
    });
  });

  it('unfolds a gap that went away and leaves unchanged ones alone', () => {
    expect(planFolds([f(5, 8), f(10, 20)], [], [f(5, 8)])).toEqual({
      create: [],
      unfold: [f(10, 20)],
      stale: [],
    });
  });

  it('forgets an old fold a created one crosses, as the editor drops it', () => {
    expect(planFolds([f(10, 30)], [], [f(20, 40)]).unfold).toEqual([]);
    expect(planFolds([f(20, 40)], [], [f(10, 30)]).unfold).toEqual([]);
  });

  it('keeps pooled folds unless a created one replaces or crosses them', () => {
    expect(planFolds([], [f(10, 40), f(60, 70), f(80, 90)], [f(10, 20), f(65, 75)]).stale).toEqual([
      f(80, 90),
    ]);
  });
});
