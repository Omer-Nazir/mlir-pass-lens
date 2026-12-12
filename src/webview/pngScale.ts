/** Sharp on a high-density screen and when zoomed in. */
const SCALE = 2;
/** Below the browser's limits for a canvas's side and area, which fail silently past them. */
const MAX_SIDE = 16384;
const MAX_AREA = 100_000_000;

/** How much to enlarge the drawing: twice, or less (even shrinking) to stay within a canvas's limits. */
export function pngScale(width: number, height: number): number {
  if (width <= 0 || height <= 0) return SCALE;
  return Math.min(
    SCALE,
    MAX_SIDE / width,
    MAX_SIDE / height,
    Math.sqrt(MAX_AREA / (width * height)),
  );
}
