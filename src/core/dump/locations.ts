import { stringLiteralEnd } from './stringLiteral';

const LOC_DEFINITION = /^\s*#loc\d*\s*=/;

/** `#loc`, `#loc12`: location aliases, which are not aliases a reader needs. */
export function isLocAlias(name: string): boolean {
  return /^#loc\d*$/.test(name);
}

/** `#loc…` alias definition lines carry only location info. */
export function isLocDefinition(line: string): boolean {
  return LOC_DEFINITION.test(line);
}

/** Each `loc(...)` in a line, with the space before it. */
export function locationSpans(line: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let at = line.indexOf('loc(');
  while (at >= 0) {
    const prev = at > 0 ? line[at - 1]! : '';
    if (/[\w$.#]/.test(prev)) {
      at = line.indexOf('loc(', at + 4);
      continue;
    }
    const close = matchingParen(line, at + 3);
    if (close < 0) break;
    spans.push({ start: prev === ' ' ? at - 1 : at, end: close + 1 });
    at = line.indexOf('loc(', close + 1);
  }
  return spans;
}

/** Removes every `loc(...)` (and the space before it) from one line. */
export function stripLocations(line: string): string {
  let out = '';
  let copied = 0;
  for (const { start, end } of locationSpans(line)) {
    out += line.slice(copied, start);
    copied = end;
  }
  return out + line.slice(copied);
}

/** Where a line's column is once its locations are removed; in a location, where that was. */
export function columnWithoutLocations(line: string, column: number): number {
  let removed = 0;
  for (const { start, end } of locationSpans(line)) {
    if (start >= column) break;
    removed += Math.min(end, column) - start;
  }
  return column - removed;
}

/** Index of the `)` matching the `(` at `open`, skipping string literals; -1 if none. */
export function matchingParen(line: string, open: number): number {
  let depth = 0;
  for (let i = open; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') i = stringLiteralEnd(line, i);
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Text with locations removed: no `#loc` definition lines and no `loc(...)`. */
export function stripLocationsFromText(text: string): string {
  if (!text.includes('loc')) return text;
  return text
    .split('\n')
    .filter((l) => !isLocDefinition(l))
    .map(stripLocations)
    .join('\n');
}

export function hasLocations(text: string): boolean {
  return /(^|[^\w$.#])loc\(/m.test(text) || /^\s*#loc/m.test(text);
}
