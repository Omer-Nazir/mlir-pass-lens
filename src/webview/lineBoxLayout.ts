import type { Box, Point } from './layout';
import type { DetailRow } from './lineDetails';
import type { Metrics } from './sizes';

/** Room inside the box round its text, as the hover's. */
const PAD_X = 8;
const PAD_Y = 4;

/** A row of the box placed in the drawing: `x` where its text starts, `y` its middle. */
export interface PlacedRow extends Point {
  text: string;
  kind: DetailRow['kind'];
}

/**
 * A line's box drawn into the graph with its top left corner at `at`, one row
 * a line, as the page shows it. A row's leading spaces become room before it:
 * a file's text collapses them.
 */
export function lineBoxLayout(
  rows: readonly DetailRow[],
  at: Point,
  metrics: Metrics,
): { box: Box; rows: PlacedRow[] } {
  const placed = rows.map((row, i): PlacedRow => {
    const text = row.text.trimStart();
    const indent = metrics.measure(row.text.slice(0, row.text.length - text.length));
    const y = at.y + PAD_Y + metrics.lineHeight * (i + 0.5);
    return { text, kind: row.kind, x: at.x + PAD_X + indent, y };
  });
  const widest = Math.max(
    0,
    ...placed.map((row) => row.x - at.x - PAD_X + metrics.measure(row.text)),
  );
  // A point from the page may be a DOMPoint, whose coordinates a spread would miss.
  const box = {
    x: at.x,
    y: at.y,
    width: widest + 2 * PAD_X,
    height: rows.length * metrics.lineHeight + 2 * PAD_Y,
  };
  return { box, rows: placed };
}

/** What an export covers: the drawing, and a box drawn into it even where it reaches past. */
export function exportArea(size: { width: number; height: number }, extra: Box | undefined): Box {
  if (!extra) return { x: 0, y: 0, width: size.width, height: size.height };
  const x = Math.min(0, extra.x);
  const y = Math.min(0, extra.y);
  return {
    x,
    y,
    width: Math.max(size.width, extra.x + extra.width) - x,
    height: Math.max(size.height, extra.y + extra.height) - y,
  };
}
