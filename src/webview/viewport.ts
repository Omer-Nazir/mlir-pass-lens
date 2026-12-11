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
