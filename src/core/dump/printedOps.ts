import { opNameOfLine, type Scope } from './header';
import type { TextRange } from './textRange';

const NEWLINE = 0x0a;
const SPACE = 0x20;
/** Enough of an op line to hold its name and symbol. */
const OP_LINE_PREFIX = 1024;
const decoder = new TextDecoder('utf-8');

// The op's own symbol comes right after its name and visibility; an `@` later
// on the line (`module attributes {x = #a<@dev>}`) is a reference.
const OWN_SYMBOL =
  /^(?:%[^=]*=\s*)?(?:"[\w.$]+"|[A-Za-z_][\w.$]*)(?:\s+(?:public|private|nested))?\s+@(?:"((?:[^"\\]|\\.)*)"|([\w$.-]+))/;

/**
 * The op a dump prints: its first column-0 line that is an op, skipping
 * aliases, comments, resource blobs and their indented continuations.
 */
export function printedOp(bytes: Uint8Array, body: readonly TextRange[]): Scope | undefined {
  for (const range of body) {
    let pos = range.start;
    while (pos < range.end) {
      const nl = indexOfByte(bytes, NEWLINE, pos, range.end);
      const end = nl < 0 ? range.end : nl;
      if (startsOp(bytes[pos]!)) {
        const line = decoder.decode(bytes.subarray(pos, Math.min(end, pos + OP_LINE_PREFIX)));
        const opName = opNameOfLine(line);
        if (opName) return { opName, symbol: ownSymbol(line) };
      }
      pos = end + 1;
    }
  }
  return undefined;
}

function startsOp(b: number): boolean {
  return (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x22 || b === 0x25;
}

function ownSymbol(line: string): string | undefined {
  const match = OWN_SYMBOL.exec(line);
  return match?.[1] ?? match?.[2];
}

/**
 * Whether the body holds an indented op with this name (and symbol, when
 * given). A nested `builtin.module` may print as `module` or in full,
 * depending on the enclosing op's default dialect.
 */
export function holdsNestedOp(
  bytes: Uint8Array,
  body: readonly TextRange[],
  scope: Scope,
): boolean {
  const names = [scope.opName];
  if (scope.opName.startsWith('builtin.')) names.push(scope.opName.slice('builtin.'.length));
  const encoder = new TextEncoder();
  for (const range of body) {
    const view = bytes.subarray(range.start, range.end);
    for (const name of names) {
      const needle = encoder.encode(name);
      for (let at = indexOf(view, needle, 0); at >= 0; at = indexOf(view, needle, at + 1)) {
        if (isNestedOpAt(view, at, needle.length, scope.symbol)) return true;
      }
    }
  }
  return false;
}

/** At least one space of indent before the name and nothing else on the line. */
function isNestedOpAt(view: Uint8Array, at: number, length: number, symbol?: string): boolean {
  let i = at - 1;
  while (i >= 0 && view[i] === SPACE) i--;
  if (i === at - 1 || (i >= 0 && view[i] !== NEWLINE)) return false;
  const next = view[at + length];
  if (next !== undefined && !/[\s({<]/.test(String.fromCharCode(next))) return false;
  if (symbol === undefined) return true;
  const nl = indexOfByte(view, NEWLINE, at, Math.min(view.length, at + OP_LINE_PREFIX));
  const line = decoder.decode(
    view.subarray(at, nl < 0 ? Math.min(view.length, at + OP_LINE_PREFIX) : nl),
  );
  return ownSymbol(line) === symbol;
}

function indexOf(view: Uint8Array, needle: Uint8Array, from: number): number {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength).indexOf(needle, from);
}

function indexOfByte(bytes: Uint8Array, byte: number, from: number, end: number): number {
  const at = bytes.indexOf(byte, from);
  return at >= 0 && at < end ? at : -1;
}
