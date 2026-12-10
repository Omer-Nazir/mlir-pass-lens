/** A run of whole lines in a source buffer. `end` is exclusive and includes the final newline. */
export interface TextRange {
  start: number;
  end: number;
  /** 0-based line number of the first line. */
  firstLine: number;
}

const decoder = new TextDecoder('utf-8');

export function decodeRanges(bytes: Uint8Array, ranges: readonly TextRange[]): string {
  return ranges.map((r) => decoder.decode(bytes.subarray(r.start, r.end))).join('');
}

/** Merges ranges that touch, keeping order. */
export function mergeRanges(ranges: readonly TextRange[]): TextRange[] {
  const merged: TextRange[] = [];
  for (const r of ranges) appendLine(merged, r.start, r.end, r.firstLine);
  return merged;
}

/** Appends a line to a range list, merging with the last range when contiguous. */
export function appendLine(ranges: TextRange[], start: number, end: number, line: number): void {
  const last = ranges[ranges.length - 1];
  if (last && last.end === start) last.end = end;
  else ranges.push({ start, end, firstLine: line });
}
