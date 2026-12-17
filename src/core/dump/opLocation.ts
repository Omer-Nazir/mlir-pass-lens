import { matchingParen } from './locations';
import { stringLiteralEnd } from './stringLiteral';

const ALIAS_DEF = /^\s*(#loc\d*)\s*=\s*loc\(/;
const ALIAS_USE = /#loc\d*\b/g;
/** Aliases name aliases rarely more than a few deep; a cycle is broken IR. */
const MAX_DEPTH = 8;

/**
 * Where a dump's ops come from, as `--mlir-print-debuginfo` prints it: each
 * op's `loc(...)`, with `#loc` aliases resolved, so two dumps of the same
 * source name an op the same way whatever their alias numbering.
 */
export class OpLocations {
  private readonly aliases = new Map<string, string>();
  private readonly read = new Map<number, string | undefined>();

  constructor(private readonly lines: readonly string[]) {
    for (const line of lines) {
      const def = ALIAS_DEF.exec(line);
      if (!def) continue;
      const open = def[0].length - 1;
      const close = matchingParen(line, open);
      if (close > open) this.aliases.set(def[1]!, line.slice(open + 1, close).trim());
    }
  }

  /**
   * The location an op's last line ends with (an op with regions prints it
   * after the closing brace); undefined without one, or if it is unknown,
   * which says nothing about where the op comes from.
   */
  of(endLine: number): string | undefined {
    if (!this.read.has(endLine)) this.read.set(endLine, this.readLine(endLine));
    return this.read.get(endLine);
  }

  private readLine(endLine: number): string | undefined {
    const line = this.lines[endLine];
    if (line === undefined) return undefined;
    let at = line.lastIndexOf('loc(');
    // `loc(` inside a longer name (`myloc(`) is not a location.
    while (at > 0 && /[\w$.#]/.test(line[at - 1]!)) at = line.lastIndexOf('loc(', at - 1);
    if (at < 0) return undefined;
    const close = matchingParen(line, at + 3);
    if (close < 0) return undefined;
    const location = this.resolve(line.slice(at + 4, close).trim());
    return location === 'unknown' ? undefined : location;
  }

  private resolve(text: string): string {
    let resolved = text;
    for (let depth = 0; depth < MAX_DEPTH && ALIAS_USE.test(resolved); depth++) {
      ALIAS_USE.lastIndex = 0;
      resolved = resolved.replace(ALIAS_USE, (name) => this.aliases.get(name) ?? name);
    }
    ALIAS_USE.lastIndex = 0;
    return resolved;
  }
}

const OPEN = '([{<';
const CLOSE = ')]}>';

/**
 * The locations a location is made of: those a pass fused when it made one op
 * of several (`fused["a":1:2, "b":3:4]`, also nested, or with metadata in
 * `<...>`), else itself. Unknown ones say nothing and are left out.
 */
export function locationParts(location: string): string[] {
  const list = fusedList(location);
  if (list === undefined) return location === 'unknown' ? [] : [location];
  return [...new Set(splitTopLevel(list).flatMap(locationParts))];
}

/** What is between the brackets of `fused<...>[...]`; undefined for any other location. */
function fusedList(location: string): string | undefined {
  if (!/^fused\s*[<[]/.test(location)) return undefined;
  let open = 'fused'.length;
  while (location[open] === ' ') open++;
  if (location[open] === '<') {
    open = closerOf(location, open);
    if (open < 0) return undefined;
    open = location.indexOf('[', open);
    if (open < 0) return undefined;
  }
  const close = closerOf(location, open);
  return close < 0 ? undefined : location.slice(open + 1, close);
}

/** Index of the bracket closing the one at `open`; -1 without one. */
function closerOf(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') i = stringLiteralEnd(text, i);
    else if (OPEN.includes(ch)) depth++;
    // Not the arrow of a type in the metadata.
    else if (CLOSE.includes(ch) && !(ch === '>' && text[i - 1] === '-') && --depth === 0) return i;
  }
  return -1;
}

function splitTopLevel(list: string): string[] {
  const items: string[] = [];
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i]!;
    if (ch === '"') i = stringLiteralEnd(list, i);
    else if (OPEN.includes(ch)) {
      const close = closerOf(list, i);
      if (close < 0) break;
      i = close;
    } else if (ch === ',') {
      items.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  items.push(list.slice(start).trim());
  return items.filter((item) => item !== '');
}
