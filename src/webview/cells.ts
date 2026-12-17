import type { OperandGroup } from '../core/graph/operandGroups';
import { type Metrics, NAME_GAP, stripHeight } from './sizes';

/** What ends in each cell, in order: values' lines on a closed op, arguments' names in an open one's strip. */
export type CellContents = Record<OperandGroup, readonly string[]>;

/** One cell of a row, from the row's left. */
export interface Cell {
  group: OperandGroup;
  x: number;
  width: number;
  /** `ins`, `outs`, or none for the operands in neither group. */
  caption: string;
}

/** The cells of an op with `ins` and `outs`, side by side, from the row's left. */
export interface CellRow {
  width: number;
  height: number;
  /** `ins`, then `outs`, then, when it holds anything, the cell for the rest. */
  cells: Cell[];
  /** Where each item's line is, by group, in the order of the contents. */
  at: Record<OperandGroup, number[]>;
}

/** The cells of a closed op's band and of an open op's strip. */
export interface CellPlans {
  /** The band on a closed op's top edge, at least `width` wide. */
  band: (contents: CellContents, width: number) => CellRow;
  /** An open op's strip: each argument's name fits right of its line. */
  strip: (contents: CellContents) => CellRow;
}

const GROUPS: readonly OperandGroup[] = ['ins', 'outs', 'other'];
const CAPTIONS: Readonly<Record<OperandGroup, string>> = { ins: 'ins', outs: 'outs', other: '' };
/** Captions are smaller than the editor's font: they name cells, not values. */
export const CAPTION_SCALE = 0.75;
/** Room on each side of a caption. */
export const CAPTION_PAD = 5;
/** How far apart lines end in a closed op's band. */
const SLOT = 16;
/** Room after a cell's last line, or in a cell with none. */
const CELL_END = 4;
/** A cell without a caption starts this far before its first line's room. */
const BARE_START = 2;

/** The cell plans for text measured with `metrics`. */
export function cellPlans(metrics: Metrics): CellPlans {
  const captionRoom = (group: OperandGroup): number =>
    CAPTIONS[group] === ''
      ? BARE_START
      : metrics.measure(CAPTIONS[group]) * CAPTION_SCALE + 2 * CAPTION_PAD;
  const bandHeight = Math.ceil(metrics.lineHeight * CAPTION_SCALE);
  return {
    band: (contents, width) => {
      const groups = shown(contents);
      const need = groups.map((g) => {
        const n = contents[g].length;
        return captionRoom(g) + (n > 0 ? SLOT * n : 0) + CELL_END;
      });
      const total = need.reduce((a, b) => a + b, 0);
      const rowWidth = Math.ceil(Math.max(width, total));
      // A label wider than the lines need: each cell gets its share of the room.
      const stretch = rowWidth / total;
      return row(
        groups,
        bandHeight,
        rowWidth,
        (_, i) => need[i]! * stretch,
        (g, x, w) => {
          const start = x + captionRoom(g);
          const room = w - captionRoom(g) - CELL_END * stretch;
          const n = contents[g].length;
          return contents[g].map((_, k) => start + (room * (k + 0.5)) / n);
        },
      );
    },
    strip: (contents) => {
      const groups = shown(contents);
      const item = (name: string): number => metrics.measure(name) + 3 * NAME_GAP;
      const widths = groups.map(
        (g) =>
          captionRoom(g) +
          (contents[g].length > 0
            ? contents[g].reduce((sum, name) => sum + item(name), 0)
            : CELL_END),
      );
      const rowWidth = Math.ceil(widths.reduce((a, b) => a + b, 0));
      return row(
        groups,
        stripHeight(metrics),
        rowWidth,
        (_, i) => widths[i]!,
        (g, x) => {
          let next = x + captionRoom(g);
          return contents[g].map((name) => {
            const line = next + NAME_GAP;
            next += item(name);
            return line;
          });
        },
      );
    },
  };
}

/** `ins` and `outs` always, so `ins` is on the left; the rest only when there is any. */
function shown(contents: CellContents): OperandGroup[] {
  return GROUPS.filter((g) => g !== 'other' || contents.other.length > 0);
}

function row(
  groups: readonly OperandGroup[],
  height: number,
  width: number,
  widthOf: (group: OperandGroup, index: number) => number,
  lines: (group: OperandGroup, x: number, width: number) => number[],
): CellRow {
  const at: Record<OperandGroup, number[]> = { ins: [], outs: [], other: [] };
  let x = 0;
  const cells = groups.map((group, i): Cell => {
    const cell = { group, x, width: widthOf(group, i), caption: CAPTIONS[group] };
    at[group] = lines(group, x, cell.width);
    x += cell.width;
    return cell;
  });
  return { width, height, cells, at };
}
