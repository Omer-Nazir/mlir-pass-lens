import { describe, expect, it } from 'vitest';
import { History } from '../../src/core/nav/history';

describe('History', () => {
  it('undoes and redoes in order, keeping the subject line', () => {
    const h = new History<string>();
    expect(h.canUndo).toBe(false);
    h.record('a', 1); // a -> b
    h.record('b', 2); // b -> c
    expect(h.undo('c', 9)).toEqual({ state: 'b', subjectLine: 2 });
    expect(h.undo('b', 9)).toEqual({ state: 'a', subjectLine: 1 });
    expect(h.canUndo).toBe(false);
    expect(h.redo('a', 9)).toEqual({ state: 'b', subjectLine: 1 });
    expect(h.redo('b', 9)).toEqual({ state: 'c', subjectLine: 2 });
    expect(h.canRedo).toBe(false);
  });

  it('clears redo on a new change', () => {
    const h = new History<string>();
    h.record('a', 1);
    h.undo('b', 1);
    h.record('a', 3);
    expect(h.canRedo).toBe(false);
  });

  it('maps entries after a rebuild and drops those that no longer resolve', () => {
    const h = new History<string>();
    h.record('keep', 1);
    h.record('drop', 2);
    h.map((s) => (s === 'drop' ? undefined : s.toUpperCase()));
    expect(h.undo('now', 0)).toEqual({ state: 'KEEP', subjectLine: 1 });
    expect(h.canUndo).toBe(false);
  });
});
