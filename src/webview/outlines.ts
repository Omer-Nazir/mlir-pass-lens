/** A rectangle with rounded corners, as the graph draws it. */
export interface Rounded {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

/** The stroke widths the page's CSS gives a co-focus outline and a mark's outline. */
export const CO_FOCUS_WIDTH = 2;
export const MARK_WIDTH = 2;

/** How far outside a node the middle of its co-focus's outline is. */
const GROUP_GAP = 1.5;

/** A shape grown by `by` on every side, its corners around the same centres. */
function grown(shape: Rounded, by: number): Rounded {
  return {
    x: shape.x - by,
    y: shape.y - by,
    width: shape.width + 2 * by,
    height: shape.height + 2 * by,
    rx: shape.rx + by,
  };
}

/** The outline of one of the ops the focus was followed to from another pass, against its border. */
export function coFocusOutlineOf(box: Rounded): Rounded {
  return grown(box, GROUP_GAP);
}

/**
 * The outline of a marked shape: its inner edge on the shape's, or on the
 * outer edge of the co-focus outline it has, so the two show as one thicker
 * border, both outlines stay visible, and no gap opens at the corners.
 */
export function markOutlineOf(shape: Rounded, coFocus: Rounded | undefined): Rounded {
  const inner = coFocus === undefined ? shape : grown(coFocus, CO_FOCUS_WIDTH / 2);
  return grown(inner, MARK_WIDTH / 2);
}
