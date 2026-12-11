import { describe, expect, it } from 'vitest';
import { fitView, MAX_SCALE, MIN_SCALE, panBy, zoomAt } from '../../src/webview/viewport';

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
});
