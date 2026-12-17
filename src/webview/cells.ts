import type { OperandGroup } from '../core/graph/operandGroups';
import { type Metrics, NAME_GAP, stripHeight } from './sizes';

/** What ends in each group, in order: values' lines on a closed op, arguments' names in an open one's strip. */
export type CellContents = Record<OperandGroup, readonly string[]>;

/** One group's part of a row, from the row's left. A tick marks where each part but the first starts. */
export interface Cell {
  group: OperandGroup;
  x: number;
}

/** The groups of an op with `ins` and `outs`, side by side, from the row's left. */
export interface CellRow {
  width: number;
  /** `ins`, then `outs`, then, when it holds anything, the part for the rest. */
  cells: Cell[];
  /** Where each item's line is, by group, in the order of the contents. */
  at: Record<OperandGroup, number[]>;
}

/** The groups along a closed op's top edge and in an open op's strip. */
export interface CellPlans {
  /** A closed op's top edge, at least `width` wide. */
  top: (contents: CellContents, width: number) => CellRow;
  /** An open op's strip: each argument's name fits right of its line. */
  strip: (contents: CellContents) => CellRow;
  /** How tall a strip is drawn. */
  stripHeight: number;
}

const GROUPS: readonly OperandGroup[] = ['ins', 'outs', 'other'];
/** How far apart lines end on a closed op's top edge. */
const SLOT = 16;
/** The room a group without operands gets, so that its tick shows it is empty. */
const EMPTY = 8;
/** Room at each end of a closed op's top edge, clear of its corners. */
const END = 6;

/** The plans for text measured with `metrics`. */
export function cellPlans(metrics: Metrics): CellPlans {
  return {
    top: (contents, width) => {
      const groups = shown(contents);
      const counts = groups.map((g) => contents[g].length);
      const need = counts.map((n) => (n > 0 ? SLOT * n : EMPTY));
      const total = 2 * END + need.reduce((a, b) => a + b, 0);
      const rowWidth = Math.ceil(Math.max(width, total));
      // A label wider than the lines need: the room goes to the groups with lines, so an empty
      // one stays narrow and its tick near its end.
      const lines = counts.reduce((a, b) => a + b, 0);
      const extra = lines > 0 ? (rowWidth - total) / lines : 0;
      const widths = need.map((w, i) => w + extra * counts[i]!);
      return row(groups, rowWidth, END, widths, (g, x, w) => {
        const n = contents[g].length;
        return contents[g].map((_, k) => x + (w * (k + 0.5)) / n);
      });
    },
    strip: (contents) => {
      const groups = shown(contents);
      const item = (name: string): number => metrics.measure(name) + 3 * NAME_GAP;
      const widths = groups.map((g) =>
        contents[g].length > 0 ? contents[g].reduce((sum, name) => sum + item(name), 0) : EMPTY,
      );
      const rowWidth = Math.ceil(widths.reduce((a, b) => a + b, 0));
      return row(groups, rowWidth, 0, widths, (g, x) => {
        let next = x;
        return contents[g].map((name) => {
          const line = next + NAME_GAP;
          next += item(name);
          return line;
        });
      });
    },
    stripHeight: stripHeight(metrics),
  };
}

/** `ins` and `outs` always, so `ins` is on the left; the rest only when there is any. */
function shown(contents: CellContents): OperandGroup[] {
  return GROUPS.filter((g) => g !== 'other' || contents.other.length > 0);
}

function row(
  groups: readonly OperandGroup[],
  width: number,
  start: number,
  widths: readonly number[],
  lines: (group: OperandGroup, x: number, width: number) => number[],
): CellRow {
  const at: Record<OperandGroup, number[]> = { ins: [], outs: [], other: [] };
  let x = start;
  const cells = groups.map((group, i): Cell => {
    const cell = { group, x };
    at[group] = lines(group, x, widths[i]!);
    x += widths[i]!;
    return cell;
  });
  return { width, cells, at };
}
