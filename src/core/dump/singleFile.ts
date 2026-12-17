import { type DumpHeader, isHeaderLine, parseHeader, type Scope } from './header';
import type { Steps } from '../steps';
import { appendLine, mergeRanges, type TextRange } from './textRange';

export interface RawDump {
  /** Undefined for the preamble (IR before the first header). */
  header: DumpHeader | undefined;
  /** 0-based line of the header, or of the preamble's first IR line. */
  headerLine: number;
  /** IR lines after the header, with non-IR lines set aside. */
  body: TextRange[];
}

export interface SingleFileIndex {
  dumps: RawDump[];
  /** Diagnostics, timing report and stray text; empty when there is none. */
  log: TextRange[];
  /** Dumps for different ops of the same kind interleave (threaded run). */
  interleaved: boolean;
}

/** How much of the file is split in one step. */
const STEP_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;
const SPACE = 0x20;
const TAB = 0x09;
const CR = 0x0d;
const decoder = new TextDecoder('utf-8');

// Column-0 lines that belong to IR. Ops at the top of a dump are `module`,
// dialect-prefixed (`func.func`, `hal.executable`), generic, or have results.
const IR_START =
  /^(?:\}|\^|\/\/|[#!][\w$.-]+\s*=|(?:%[^=]*=\s*)?(?:"[^"]+"|module\b|[A-Za-z_][\w$]*(?:\.[\w$]+)+)(?=[\s({<]|$))/;
// The printer can break a long attribute (e.g. `#util.composite<..., [`)
// across lines and put its closing `]>` at column 0. Such a line only ever
// closes something the IR above opened, so it continues that IR.
const IR_CLOSER = /^[\])>]/;
const BLOB_OPEN = '{-#';
const BLOB_CLOSE = Buffer.from('\n#-}');

/**
 * Splits a single-file pass dump into dumps and a log. Text that isn't IR
 * (diagnostics, the timing report, stray output) is recognised by layout:
 * IR either starts at column 0 with an op, alias, `}` or comment, is
 * indented below such a line, or closes a bracket the IR above left open. Anything else at column 0 starts log text, and
 * the indented lines after it (diagnostic snippets, timing rows) stay in it.
 */
export function* indexSingleFile(input: Uint8Array): Steps<SingleFileIndex> {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const dumps: RawDump[] = [];
  const log: TextRange[] = [];
  const preamble: RawDump = { header: undefined, headerLine: 0, body: [] };
  let current: RawDump = preamble;
  let inIr = false;
  let preambleHasIr = false;
  let line = 0;
  let pos = 0;
  let stepEnd = STEP_BYTES;

  while (pos < bytes.length) {
    if (pos >= stepEnd) {
      yield;
      stepEnd = pos + STEP_BYTES;
    }
    const nl = bytes.indexOf(NEWLINE, pos);
    let end = nl < 0 ? bytes.length : nl + 1;
    const first = bytes[pos]!;
    let lineCount = 1;

    if (isBlankLine(bytes, pos, end) || first === SPACE || first === TAB) {
      appendLine(inIr ? current.body : log, pos, end, line);
    } else {
      const text = decoder.decode(bytes.subarray(pos, end)).replace(/\r?\n$/, '');
      if (isHeaderLine(text)) {
        current = { header: parseHeader(text), headerLine: line, body: [] };
        dumps.push(current);
        inIr = true;
      } else if (text.startsWith(BLOB_OPEN)) {
        // Resource blobs can be hundreds of MB of hex: jump to the close marker.
        const close = bytes.indexOf(BLOB_CLOSE, pos);
        if (close >= 0) {
          const closeEnd = bytes.indexOf(NEWLINE, close + 1);
          end = closeEnd < 0 ? bytes.length : closeEnd + 1;
          lineCount = countNewlines(bytes, pos, end) + (closeEnd < 0 ? 1 : 0);
        }
        appendLine(current.body, pos, end, line);
        inIr = true;
      } else if (IR_START.test(text) || (inIr && IR_CLOSER.test(text))) {
        if (current === preamble && !preambleHasIr) {
          preambleHasIr = true;
          preamble.headerLine = line;
        }
        appendLine(current.body, pos, end, line);
        inIr = true;
      } else {
        appendLine(log, pos, end, line);
        inIr = false;
      }
    }
    line += lineCount;
    pos = end;
  }

  if (preambleHasIr) {
    dumps.unshift(preamble);
  } else {
    for (const r of preamble.body) log.push(r);
    log.sort((a, b) => a.start - b.start);
  }
  return { dumps, log: mergeRanges(log), interleaved: detectInterleaving(dumps) };
}

function isBlankLine(bytes: Buffer, start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    if (b !== SPACE && b !== TAB && b !== CR && b !== NEWLINE) return false;
  }
  return true;
}

function countNewlines(bytes: Buffer, start: number, end: number): number {
  let n = 0;
  for (let i = bytes.indexOf(NEWLINE, start); i >= 0 && i < end; i = bytes.indexOf(NEWLINE, i + 1))
    n++;
  return n;
}

/**
 * A single-threaded pass manager runs a nested pipeline on one op at a time,
 * so dumps for ops of the same kind come in contiguous blocks. Returning to
 * an op of that kind after moving on to a sibling means threads interleaved.
 */
function detectInterleaving(dumps: readonly RawDump[]): boolean {
  let opName: string | undefined;
  let symbol: string | undefined;
  let finished = new Set<string | undefined>();
  for (const dump of dumps) {
    const scope: Scope | undefined = dump.header?.scope;
    if (!scope || scope.opName !== opName) {
      opName = scope?.opName;
      symbol = scope?.symbol;
      finished = new Set();
      continue;
    }
    if (scope.symbol === symbol) continue;
    finished.add(symbol);
    if (finished.has(scope.symbol)) return true;
    symbol = scope.symbol;
  }
  return false;
}
