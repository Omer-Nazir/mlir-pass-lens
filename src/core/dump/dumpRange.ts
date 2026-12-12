import { type DumpHeader, isHeaderLine, parseHeader } from './header';

/**
 * The lines of the dump that contains `line`: from the line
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

/** One dump of a file of dumps: its IR lines and, past the first, the header above them. */
export interface FileDump {
  start: number;
  end: number;
  header: DumpHeader | undefined;
}

/**
 * The dumps of a single-file pass dump, in order: the IR before the first
 * header (if any), then one per header, up to the next.
 */
export function fileDumps(lines: readonly string[]): FileDump[] {
  const dumps: FileDump[] = [];
  let start = 0;
  let header: DumpHeader | undefined;
  const close = (end: number): void => {
    // Text before the first header counts only if there is any.
    if (header || lines.slice(start, end + 1).some((l) => l.trim() !== ''))
      dumps.push({ start, end, header });
  };
  lines.forEach((line, i) => {
    if (!isHeaderLine(line)) return;
    close(i - 1);
    start = i + 1;
    header = parseHeader(line);
  });
  close(lines.length - 1);
  return dumps;
}
