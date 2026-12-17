import {
  centreOn,
  firstView,
  keepInPlace,
  panBy,
  type Size,
  type View,
  wholeView,
  zoomAt,
} from './viewport';

const TAP_SLOP = 4;

interface Point {
  x: number;
  y: number;
}

/** Drag to pan and wheel to zoom an SVG layer. */
export class PanZoom {
  private view: View = { x: 0, y: 0, scale: 1 };
  private drag:
    { pointer: number; button: number; x: number; y: number; moved: boolean } | undefined;

  /** `onTap`: a press and release of the left or middle button that didn't drag. */
  constructor(
    private readonly svg: SVGSVGElement,
    private readonly layer: SVGGElement,
    onTap: (e: PointerEvent) => void,
  ) {
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      const { button, pointerId: pointer, clientX: x, clientY: y } = e;
      this.drag = { pointer, button, x, y, moved: false };
      svg.setPointerCapture(e.pointerId);
    });
    // A middle press would start the browser's autoscroll.
    svg.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    svg.addEventListener('pointermove', (e) => {
      const drag = this.drag;
      if (drag?.pointer !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      // A hand never holds still: a few pixels of travel are still a click.
      if (!drag.moved && Math.hypot(dx, dy) < TAP_SLOP) return;
      drag.moved = true;
      // Only the left button pans.
      if (drag.button !== 0) return;
      svg.classList.add('dragging');
      this.set(panBy(this.view, dx, dy));
      this.drag = { ...drag, x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent, tap: boolean): void => {
      const drag = this.drag;
      if (drag?.pointer !== e.pointerId) return;
      this.drag = undefined;
      svg.classList.remove('dragging');
      if (tap && !drag.moved && e.button === drag.button) onTap(e);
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

  /** The whole drawing again, or its top around `start` when it is too large. */
  whole(content: Size, start: Point | undefined): void {
    this.set(wholeView(content, this.windowSize(), start));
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
    return this.drag?.button === 0 && this.drag.moved;
  }

  private set(view: View): void {
    this.view = view;
    this.layer.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`);
  }
}
