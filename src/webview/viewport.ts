/** Pan and zoom: screen = content * scale + (x, y). */
export interface View {
  x: number;
  y: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MIN_SCALE = 0.02;
export const MAX_SCALE = 4;
/** Below this, fitting shows no node as a box: a first view shows the focus instead. */
export const MIN_FIT_SCALE = 0.1;
/** Fitting never enlarges a small graph past its natural size. */
const FIT_MAX_SCALE = 1;
const MARGIN = 16;

/** The whole content centred in the window, as large as fits (and no larger than 1:1). */
export function fitView(content: Size, window: Size): View {
  const room = { width: window.width - 2 * MARGIN, height: window.height - 2 * MARGIN };
  const fit = Math.min(
    room.width / Math.max(content.width, 1),
    room.height / Math.max(content.height, 1),
  );
  const scale = clamp(Math.min(fit, FIT_MAX_SCALE));
  return {
    x: (window.width - content.width * scale) / 2,
    y: (window.height - content.height * scale) / 2,
    scale,
  };
}

/**
 * The view of a first drawing: all of the graph when it fits at a scale
 * where nodes still show; otherwise the focus, centred at natural size.
 */
export function firstView(
  content: Size,
  window: Size,
  focus: { x: number; y: number } | undefined,
): View {
  const fit = fitView(content, window);
  if (fit.scale >= MIN_FIT_SCALE || !focus) return fit;
  return centreOn({ x: 0, y: 0, scale: 1 }, focus, window);
}

/**
 * Center on Graph: all of the graph where nodes still show; otherwise its top at
 * natural size, with `start`, its first node, in the middle as far as the graph reaches.
 */
export function wholeView(content: Size, window: Size, start: { x: number } | undefined): View {
  const fit = fitView(content, window);
  if (fit.scale >= MIN_FIT_SCALE) return fit;
  const left = window.width - MARGIN - content.width;
  const x =
    left >= MARGIN
      ? (window.width - content.width) / 2
      : Math.min(Math.max(window.width / 2 - (start?.x ?? 0), left), MARGIN);
  return { x, y: MARGIN, scale: 1 };
}

/** The middle of the topmost box, the first of those as high. */
export function topmost(
  boxes: Iterable<{ x: number; y: number; width: number; height: number }>,
): { x: number; y: number } | undefined {
  let top: { x: number; y: number; width: number; height: number } | undefined;
  for (const box of boxes) if (!top || box.y < top.y) top = box;
  return top && { x: top.x + top.width / 2, y: top.y + top.height / 2 };
}

/** Zooms by `factor`, keeping the content point under `at` (a screen point) in place. */
export function zoomAt(view: View, factor: number, at: { x: number; y: number }): View {
  const scale = clamp(view.scale * factor);
  const ratio = scale / view.scale;
  return { x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio, scale };
}

export function panBy(view: View, dx: number, dy: number): View {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

function clamp(scale: number): number {
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
}

/** Moves the view so content that moved from `before` to `after` stays at the same screen point. */
export function keepInPlace(
  view: View,
  before: { x: number; y: number },
  after: { x: number; y: number },
): View {
  return panBy(view, (before.x - after.x) * view.scale, (before.y - after.y) * view.scale);
}

/** Centres a content point in the window, keeping the scale. */
export function centreOn(view: View, point: { x: number; y: number }, window: Size): View {
  return {
    ...view,
    x: window.width / 2 - point.x * view.scale,
    y: window.height / 2 - point.y * view.scale,
  };
}

/**
 * The node to keep in place when a graph without a focus is laid out anew: the
 * one acted on, else the one nearest to `at`, of those in both drawings.
 */
export function steadyNode(
  before: ReadonlyMap<string, { x: number; y: number }>,
  after: ReadonlyMap<string, unknown>,
  acted: string | undefined,
  at: { x: number; y: number },
): string | undefined {
  if (acted !== undefined && before.has(acted) && after.has(acted)) return acted;
  let nearest: string | undefined;
  let least = Infinity;
  for (const [id, { x, y }] of before) {
    const distance = Math.hypot(x - at.x, y - at.y);
    if (distance >= least || !after.has(id)) continue;
    nearest = id;
    least = distance;
  }
  return nearest;
}
