import type { Box, Layout, Point } from './layout';

/**
 * The innermost open region box around a point in the drawing, if any: the
 * box the pointer is inside, whose arrows show while it is there.
 */
export function regionAt(layout: Layout, point: Point): string | undefined {
  let inside: string | undefined;
  let smallest = Infinity;
  for (const id of layout.regions) {
    const box = layout.boxes.get(id);
    if (!box) continue;
    // Boxes nest, never overlap otherwise: the smallest around the point is the innermost.
    const area = box.width * box.height;
    if (within(box, point) && area < smallest) {
      inside = id;
      smallest = area;
    }
  }
  return inside;
}

/** Whether a point is in the open box of a region op, or in one nested in it. */
export function inRegionOf(layout: Layout, id: string, point: Point): boolean {
  const box = layout.regions.has(id) ? layout.boxes.get(id) : undefined;
  return box !== undefined && within(box, point);
}

function within(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  );
}
