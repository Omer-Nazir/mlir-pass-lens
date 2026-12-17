import {
  centreOn,
  firstView,
  keepInPlace,
  outlineZoom,
  panBy,
  type Size,
  type View,
  zoomAt,
} from './viewport';

const TAP_SLOP = 4;

/** The CSS variable the outlines' width is worked out from. */
export const OUTLINE_ZOOM = '--outline-zoom';

interface Point {
  x: number;
  y: number;
}

/** Drag to pan and wheel to zoom an SVG layer. */
export class PanZoom {
  private view: View = { x: 0, y: 0, scale: 1 };
  private drag: { pointer: number; x: number; y: number; moved: boolean } | undefined;

  /** `onTap`: a press and release that didn't drag, at its client position. */
  constructor(
    private readonly svg: SVGSVGElement,
    private readonly layer: SVGGElement,
    onTap: (x: number, y: number) => void,
  ) {
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', (e) => {
      const drag = this.drag;
      if (drag?.pointer !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      // A hand never holds still: a few pixels of travel are still a click.
      if (!drag.moved && Math.hypot(dx, dy) < TAP_SLOP) return;
      drag.moved = true;
      svg.classList.add('dragging');
      this.set(panBy(this.view, dx, dy));
      this.drag = { ...drag, x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent, tap: boolean): void => {
      const drag = this.drag;
      if (drag?.pointer !== e.pointerId) return;
      this.drag = undefined;
      svg.classList.remove('dragging');
      if (tap && !drag.moved) onTap(e.clientX, e.clientY);
    };
    svg.addEventListener('pointerup', (e) => end(e, true));
    svg.addEventListener('pointercancel', (e) => end(e, false));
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

  /** The first view of a drawing: all of it, or around the focus when it is too large. */
  first(content: Size, focus: Point | undefined): void {
    this.set(firstView(content, this.windowSize(), focus));
  }

  /** Content moved from `before` to `after` (a new layout): keep it where it was on screen. */
  keep(before: Point, after: Point): void {
    this.set(keepInPlace(this.view, before, after));
  }

  centre(point: Point): void {
    this.set(centreOn(this.view, point, this.windowSize()));
  }

  /** The content point in the middle of the window. */
  get middle(): Point {
    const { width, height } = this.windowSize();
    const { x, y, scale } = this.view;
    return { x: (width / 2 - x) / scale, y: (height / 2 - y) / scale };
  }

  private windowSize(): Size {
    const { width, height } = this.svg.getBoundingClientRect();
    return { width, height };
  }

  get current(): View {
    return this.view;
  }

  get dragging(): boolean {
    return this.drag?.moved ?? false;
  }

  private set(view: View): void {
    // Only when it changes: every node's style is worked out again.
    const zoom = String(outlineZoom(view.scale));
    if (this.layer.style.getPropertyValue(OUTLINE_ZOOM) !== zoom)
      this.layer.style.setProperty(OUTLINE_ZOOM, zoom);
    this.view = view;
    this.layer.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`);
  }
}
