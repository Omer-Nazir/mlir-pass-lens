import { describe, expect, it } from 'vitest';
import {
  centreOn,
  firstView,
  fitView,
  keepInPlace,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  steadyNode,
  topmost,
  wholeView,
  zoomAt,
} from '../../src/webview/viewport';

describe('viewport', () => {
  it('fits a large graph inside the window, centred', () => {
    const view = fitView({ width: 2000, height: 1000 }, { width: 532, height: 400 });
    expect(view.scale).toBeCloseTo(0.25);
    expect(view.x + 1000 * view.scale).toBeCloseTo(266); // the content's centre is the window's
    expect(view.y + 500 * view.scale).toBeCloseTo(200);
  });

  it('never enlarges a small graph past its natural size', () => {
    const view = fitView({ width: 100, height: 50 }, { width: 800, height: 600 });
    expect(view).toEqual({ x: 350, y: 275, scale: 1 });
  });

  it('first shows the whole graph, or the focus at natural size when nodes would vanish', () => {
    const window = { width: 800, height: 600 };
    expect(firstView({ width: 2000, height: 1000 }, window, { x: 5, y: 5 })).toEqual(
      fitView({ width: 2000, height: 1000 }, window),
    );
    expect(firstView({ width: 190000, height: 30000 }, window, { x: 1000, y: 500 })).toEqual({
      x: -600,
      y: -200,
      scale: 1,
    });
  });

  it('zooms around the pointer, within limits', () => {
    const view = { x: 10, y: 20, scale: 1 };
    const zoomed = zoomAt(view, 2, { x: 110, y: 70 });
    // The content point under the pointer stays under it.
    expect((110 - zoomed.x) / zoomed.scale).toBeCloseTo((110 - view.x) / view.scale);
    expect((70 - zoomed.y) / zoomed.scale).toBeCloseTo((70 - view.y) / view.scale);
    expect(zoomAt(view, 1e6, { x: 0, y: 0 }).scale).toBe(MAX_SCALE);
    expect(zoomAt(view, 1e-6, { x: 0, y: 0 }).scale).toBe(MIN_SCALE);
  });

  it('pans by a screen offset', () => {
    expect(panBy({ x: 1, y: 2, scale: 3 }, 10, -5)).toEqual({ x: 11, y: -3, scale: 3 });
  });

  it('keeps moved content at the same screen point, at any scale', () => {
    const view = { x: 5, y: 7, scale: 0.5 };
    const kept = keepInPlace(view, { x: 100, y: 40 }, { x: 300, y: 10 });
    expect(300 * kept.scale + kept.x).toBe(100 * view.scale + view.x);
    expect(10 * kept.scale + kept.y).toBe(40 * view.scale + view.y);
  });

  it('centres a content point in the window', () => {
    const view = centreOn({ x: 0, y: 0, scale: 2 }, { x: 50, y: 25 }, { width: 400, height: 300 });
    expect(view).toEqual({ x: 100, y: 100, scale: 2 });
  });
});

describe('Center on Graph', () => {
  const window = { width: 800, height: 600 };

  it('fits the whole graph while its nodes show', () => {
    for (const content of [
      { width: 100, height: 50 },
      { width: 5000, height: 3000 },
    ])
      expect(wholeView(content, window, { x: 5 })).toEqual(fitView(content, window));
  });

  it('goes to the top at natural size in a larger one, its first node in the middle', () => {
    const content = { width: 190000, height: 30000 };
    const view = wholeView(content, window, { x: 90000 });
    expect(view).toEqual({ x: 400 - 90000, y: 16, scale: 1 });
  });

  it('shows no more empty space beside a larger one than its margin', () => {
    const content = { width: 190000, height: 30000 };
    expect(wholeView(content, window, { x: 20 }).x).toBe(16);
    expect(wholeView(content, window, undefined).x).toBe(16);
    expect(wholeView(content, window, { x: 189990 }).x).toBe(800 - 16 - 190000);
    // Tall, but no wider than the window.
    expect(wholeView({ width: 300, height: 30000 }, window, { x: 20 })).toEqual({
      x: 250,
      y: 16,
      scale: 1,
    });
  });

  it('starts at the topmost node, the first of those as high', () => {
    const box = (x: number, y: number) => ({ x, y, width: 10, height: 4 });
    expect(topmost([box(50, 30), box(20, 10), box(90, 10)])).toEqual({ x: 25, y: 12 });
    expect(topmost([])).toBeUndefined();
  });
});

describe('steadyNode', () => {
  const before = new Map([
    ['op:1', { x: 0, y: 0 }],
    ['op:2', { x: 100, y: 0 }],
    ['op:3', { x: 100, y: 90 }],
  ]);
  const after = new Map([...before].filter(([id]) => id !== 'op:3'));

  it('is the node acted on, while it is in both drawings', () => {
    expect(steadyNode(before, after, 'op:1', { x: 100, y: 80 })).toBe('op:1');
  });

  it('is otherwise the nearest one that is in both', () => {
    expect(steadyNode(before, after, 'op:3', { x: 100, y: 80 })).toBe('op:2');
    expect(steadyNode(before, after, undefined, { x: 10, y: 0 })).toBe('op:1');
    expect(steadyNode(before, new Map(), undefined, { x: 10, y: 0 })).toBeUndefined();
  });
});
