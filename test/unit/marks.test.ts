import { describe, expect, it } from 'vitest';
import { clickKind, Marks } from '../../src/webview/marks';

const node = (id: string, line = 1, summary = `text of ${id}`) => ({ id, line, summary });

describe('marks', () => {
  it('adds a node, and takes it out again', () => {
    const marks = new Marks();
    marks.toggle(node('a'));
    marks.toggle(node('b'));
    expect([marks.has('a'), marks.has('b'), marks.has('c')]).toEqual([true, true, false]);
    marks.toggle(node('a'));
    expect(marks.has('a')).toBe(false);
    marks.clear();
    expect(marks.has('b')).toBe(false);
  });

  it('gives the marked nodes in the order of the drawing', () => {
    const marks = new Marks();
    for (const id of ['c', 'a']) marks.toggle(node(id));
    expect(marks.among(['a', 'b', 'c'].map((id) => node(id))).map((n) => n.id)).toEqual(['a', 'c']);
  });

  it('forgets a node that leaves the drawing, also if it comes back', () => {
    const marks = new Marks();
    for (const id of ['a', 'b']) marks.toggle(node(id));
    marks.keep([node('a')]);
    marks.keep([node('a'), node('b')]);
    expect([marks.has('a'), marks.has('b')]).toEqual([true, false]);
  });

  it('forgets a node whose id means another one after a source edit', () => {
    const marks = new Marks();
    for (const id of ['a', 'b', 'c']) marks.toggle(node(id));
    marks.keep([node('a'), node('b', 1, 'other'), node('c', 2)]);
    expect(['a', 'b', 'c'].map((id) => marks.has(id))).toEqual([true, false, false]);
  });
});

describe('clickKind', () => {
  const kind = (mac: boolean, held: 'ctrlKey' | 'metaKey' | 'none') =>
    clickKind({ ctrlKey: held === 'ctrlKey', metaKey: held === 'metaKey' }, mac);

  it('marks with Ctrl, or with Cmd on macOS, where Ctrl+click is a right-click', () => {
    expect([kind(false, 'none'), kind(true, 'none')]).toEqual(['plain', 'plain']);
    expect([kind(false, 'ctrlKey'), kind(true, 'metaKey')]).toEqual(['mark', 'mark']);
    expect([kind(false, 'metaKey'), kind(true, 'ctrlKey')]).toEqual(['plain', 'menu']);
  });
});
