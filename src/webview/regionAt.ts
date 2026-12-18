import type { Box, Layout, Point } from './layout';

/**
 * The innermost open region box around a point in the drawing, if any: the
 * box the pointer is inside, whose arrows show while it is there.
 */
export function regionAt(layout: Layout, point: Point): string | undefined {
  return innermost(layout, layout.regions, point);
}

/**
 * The open group whose box is the innermost around a point, if any: the
 * empty space in it, but in no region box inside it, is the group's.
 */
export function groupAt(
  layout: Layout,
  groups: readonly string[],
  point: Point,
): string | undefined {
  const inside = innermost(layout, [...layout.regions, ...groups], point);
  return inside !== undefined && groups.includes(inside) ? inside : undefined;
}

function innermost(layout: Layout, ids: Iterable<string>, point: Point): string | undefined {
  let inside: string | undefined;
  let smallest = Infinity;
  for (const id of ids) {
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
