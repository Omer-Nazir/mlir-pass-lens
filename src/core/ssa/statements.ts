import { isLocAlias } from '../dump/locations';
import { stringLiteralEnd } from '../dump/stringLiteral';

/**
 * Splits MLIR text into statements (SPEC §6.2). Error tolerant: any text
 * becomes some sequence of statements, never an exception.
 */

type StatementKind =
  /** An op; `opensRegion` when its header ends by opening a region. */
  | 'op'
  /** A block label, `^bb0(...):`. */
  | 'label'
  /** A line starting with `}`; `opensRegion` when it opens the op's next region (`} else {`). */
  | 'close';

export interface Statement {
  kind: StatementKind;
  /** First and last line (0-based, inclusive). */
  startLine: number;
  endLine: number;
  opensRegion: boolean;
}

export interface AliasDefinition {
  /** With its sigil: `#map`, `!ty`. */
  name: string;
  startLine: number;
  endLine: number;
  /** Other aliases its value uses. */
  uses: string[];
}

export interface ScannedText {
  lines: string[];
  /**
   * The lines with string-literal contents, comments and resource blobs
   * replaced by spaces. Columns match `lines`, so positions found here map
   * straight back to the text.
   */
  clean: string[];
  statements: Statement[];
  aliases: AliasDefinition[];
}

const BLOB_OPEN = /^\s*\{-#/;
const BLOB_CLOSE = /^\s*#-\}/;
const OPENERS = '([{';
const CLOSERS = ')]}';
const ALIAS_DEF = /^([#!][A-Za-z_][\w$.-]*)\s*=/;
/** A use of an alias, `#map` or `!ty`, not part of a longer name. */
export const ALIAS_USE = /(?<![\w$.])[#!][A-Za-z_][\w$.-]*/g;
/**
 * How the rest of a wrapped op starts; no op or label starts like this:
 * an operator or closer, a keyword group like `outs(` or `iter_args(` (op
 * names have a dot, or are followed by operands, not `(`), or an operand
 * `%x` that isn't a result list followed by `=`.
 */
const CONTINUES =
  /^\s*(?:->|:|[)\][]|[A-Za-z_][\w$]*\s*\(|attributes\b|%(?![\w$.#-]+(?::\d+)?(?:\s*,\s*%[\w$.#-]+(?::\d+)?)*\s*=))/;
/** A `key = value` entry of a multi-line attribute dict, as opposed to an op or label. */
const DICT_ENTRY = /^\s*(?:[A-Za-z_][\w$.-]*|"[^"]*")\s*=(?!=)/;

export function scanText(text: string): ScannedText {
  const lines = text.split(/\r?\n/);
  const clean = cleanLines(lines);
  const statements: Statement[] = [];
  const aliases: AliasDefinition[] = [];
  /** Open brackets left by headers whose region is still open (generic `({`), per region. */
  const regionTails: string[][] = [];

  let i = 0;
  while (i < lines.length) {
    const code = clean[i]!.trim();
    if (code === '') {
      i++;
      continue;
    }
    if (regionTails.length === 0 && ALIAS_DEF.test(code)) {
      const end = continuationEnd(clean, i, []);
      const name = ALIAS_DEF.exec(code)![1]!;
      // Locations are not aliases a reader needs (SPEC §6.2).
      if (!isLocAlias(name)) {
        aliases.push({
          name,
          startLine: i,
          endLine: end.line,
          uses: aliasUses(clean, i, end.line, name),
        });
      }
      i = end.line + 1;
      continue;
    }
    if (code.startsWith('}')) {
      const tail = regionTails.pop() ?? [];
      // The `}` belongs to the region being closed, not to the op's tail.
      const end = continuationEnd(clean, i, tail, clean[i]!.indexOf('}') + 1);
      if (end.opensRegion) regionTails.push(end.stack);
      statements.push({
        kind: 'close',
        startLine: i,
        endLine: end.line,
        opensRegion: end.opensRegion,
      });
      i = end.line + 1;
      continue;
    }
    const kind: StatementKind = code.startsWith('^') ? 'label' : 'op';
    const end = continuationEnd(clean, i, []);
    if (end.opensRegion) regionTails.push(end.stack);
    statements.push({ kind, startLine: i, endLine: end.line, opensRegion: end.opensRegion });
    i = end.line + 1;
  }
  return { lines, clean, statements, aliases };
}

interface StatementEnd {
  line: number;
  opensRegion: boolean;
  /** Brackets still open after the region's `{` (only when opensRegion). */
  stack: string[];
}

/**
 * Finds the last line of the statement starting at `start`. It continues
 * while brackets are unbalanced, a line ends with `,` or `=`, or the next
 * line starts like the rest of an op (`outs(`, `->`, `[`, an operand `%x`
 * not followed by `=`). A `{` left open at
 * the end of a line opens a region unless the next line is a `key = value`
 * dict entry, in which case the dict belongs to the statement.
 * Brackets on the first line are counted from `firstColumn`.
 */
function continuationEnd(
  clean: readonly string[],
  start: number,
  initial: readonly string[],
  firstColumn = 0,
): StatementEnd {
  const stack = [...initial];
  for (let i = start; i < clean.length; i++) {
    const line = clean[i]!;
    countBrackets(line, i === start ? firstColumn : 0, stack);
    const trimmed = line.trimEnd();
    if (stack[stack.length - 1] === '{' && trimmed.endsWith('{')) {
      const next = nextCodeLine(clean, i + 1);
      // A region holds ops, labels and `}`; anything else continues a list or dict.
      if (next === undefined || !(DICT_ENTRY.test(clean[next]!) || CONTINUES.test(clean[next]!))) {
        stack.pop();
        return { line: i, opensRegion: true, stack };
      }
    }
    if (stack.length === 0 && !trimmed.endsWith(',') && !trimmed.endsWith('=')) {
      const next = nextCodeLine(clean, i + 1);
      if (next === undefined || !CONTINUES.test(clean[next]!)) {
        return { line: i, opensRegion: false, stack };
      }
    }
  }
  return { line: clean.length - 1, opensRegion: false, stack };
}

/** Counts `()[]{}` (never `<>`, which `->` and `>=` unbalance) into a stack; stray closers are ignored. */
function countBrackets(code: string, from: number, stack: string[]): void {
  for (let i = from; i < code.length; i++) {
    const ch = code[i]!;
    const open = OPENERS.indexOf(ch);
    if (open >= 0) {
      stack.push(ch);
      continue;
    }
    const close = CLOSERS.indexOf(ch);
    if (close >= 0) {
      const at = stack.lastIndexOf(OPENERS[close]!);
      if (at >= 0) stack.length = at;
    }
  }
}

function nextCodeLine(clean: readonly string[], from: number): number | undefined {
  for (let i = from; i < clean.length; i++) if (clean[i]!.trim() !== '') return i;
  return undefined;
}

function aliasUses(clean: readonly string[], start: number, end: number, self: string): string[] {
  const uses = new Set<string>();
  for (let i = start; i <= end; i++) {
    const code = i === start ? clean[i]!.slice(clean[i]!.indexOf('=') + 1) : clean[i]!;
    for (const match of code.matchAll(ALIAS_USE)) {
      if (match[0] !== self && !isLocAlias(match[0])) uses.add(match[0]);
    }
  }
  return [...uses];
}

/**
 * Blanks string contents (keeping the quotes), `//` comments and
 * `{-# ... #-}` resource blobs, which can be hundreds of MB of hex and are
 * skipped without scanning their contents.
 */
function cleanLines(lines: readonly string[]): string[] {
  const clean = new Array<string>(lines.length);
  let inBlob = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // Anchored tests read only leading characters of possibly huge blob lines.
    if (inBlob || BLOB_OPEN.test(line)) {
      inBlob = !BLOB_CLOSE.test(line) && !endsWithBlobClose(line);
      clean[i] = '';
      continue;
    }
    clean[i] = blankStringsAndComments(line);
  }
  return clean;
}

/** `#-}` at the end of a line, read from the end so a huge blob line isn't scanned. */
function endsWithBlobClose(line: string): boolean {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
  return line.slice(Math.max(0, end - 3), end) === '#-}';
}

function blankStringsAndComments(line: string): string {
  if (!line.includes('"') && !line.includes('//')) return line;
  let out = '';
  let copied = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      const close = Math.min(stringLiteralEnd(line, i), line.length);
      out += line.slice(copied, i + 1) + ' '.repeat(Math.max(0, close - i - 1));
      copied = close;
      i = close;
    } else if (ch === '/' && line[i + 1] === '/') {
      return out + line.slice(copied, i) + ' '.repeat(line.length - i);
    }
  }
  return out + line.slice(copied);
}
