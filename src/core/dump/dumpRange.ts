import { isHeaderLine } from './header';

/**
 * The lines of the dump that contains `line` (SPEC §5.1, §6): from the line
 * after the header before it to the line before the next header. A text
 * without headers is analysed whole.
 */
export function dumpRangeAt(
  lines: readonly string[],
  line: number,
): { start: number; end: number } {
  let start = 0;
  for (let i = Math.min(line, lines.length - 1); i >= 0; i--) {
    if (isHeaderLine(lines[i]!)) {
      start = i + 1;
      break;
    }
  }
  let end = lines.length - 1;
  for (let i = Math.max(line + 1, start); i < lines.length; i++) {
    if (isHeaderLine(lines[i]!)) {
      end = i - 1;
      break;
    }
  }
  return { start, end };
}
