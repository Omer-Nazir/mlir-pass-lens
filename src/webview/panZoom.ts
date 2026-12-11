import { fitView, panBy, type Size, type View, zoomAt } from './viewport';

/** Drag to pan and wheel to zoom an SVG layer. */
export class PanZoom {
  private view: View = { x: 0, y: 0, scale: 1 };
  private drag: { pointer: number; x: number; y: number } | undefined;

  constructor(
    private readonly svg: SVGSVGElement,
    private readonly layer: SVGGElement,
  ) {
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
      svg.setPointerCapture(e.pointerId);
      svg.classList.add('dragging');
    });
    svg.addEventListener('pointermove', (e) => {
      if (this.drag?.pointer !== e.pointerId) return;
      this.set(panBy(this.view, e.clientX - this.drag.x, e.clientY - this.drag.y));
      this.drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent): void => {
      if (this.drag?.pointer !== e.pointerId) return;
      this.drag = undefined;
      svg.classList.remove('dragging');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const bounds = svg.getBoundingClientRect();
        // Pixel deltas from a touchpad are small and many; line deltas from a wheel are few.
        const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
        const at = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
        this.set(zoomAt(this.view, Math.exp(-delta * 0.0015), at));
      },
      { passive: false },
    );
  }

  /** Shows all of the content, centred. */
  fit(content: Size): void {
    const { width, height } = this.svg.getBoundingClientRect();
    this.set(fitView(content, { width, height }));
  }

  private set(view: View): void {
    this.view = view;
    this.layer.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`);
  }
}
