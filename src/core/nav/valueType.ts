import { stripLocations } from '../dump/locations';
import type { SsaGraph, Value } from '../ssa/graph';

/**
 * A value's type as printed, best effort: the `: type` after a block
 * argument, or for a result the types after the op's last top-level `->`
 * (else its last top-level ` : `), picked by result index.
 */
export function valueType(graph: SsaGraph, value: Value): string | undefined {
  const { lines, clean } = graph.structure.scanned;
  if (value.def.kind === 'argument') {
    const line = lines[value.span.line] ?? '';
    if (line[value.span.end] !== ':') return undefined;
    return splitTopLevel(line.slice(value.span.end + 1), true)[0]?.trim() || undefined;
  }
  const op = value.def.op;
  // Locations would otherwise trail the last type.
  const header = stripLocations(lines.slice(op.startLine, op.headerEndLine + 1).join(' '));
  const code = stripLocations(clean.slice(op.startLine, op.headerEndLine + 1).join(' '));
  const cut = lastTopLevel(code, '->') ?? lastTopLevel(code, ' : ');
  if (cut === undefined) return undefined;
  let types = header
    .slice(cut.end)
    .replace(/\{\s*$/, '')
    .trim();
  if (types.startsWith('(') && types.endsWith(')')) types = types.slice(1, -1);
  const list = splitTopLevel(types, false)
    .map((t) => t.trim())
    .filter(Boolean);
  return list.length > value.def.index ? list[value.def.index] : list[0];
}

function lastTopLevel(code: string, token: string): { start: number; end: number } | undefined {
  let depth = 0;
  let found: { start: number; end: number } | undefined;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!;
    if ('([{<'.includes(ch) && !(ch === '<' && code[i - 1] === '-')) depth++;
    else if (')]}>'.includes(ch) && !(ch === '>' && code[i - 1] === '-')) depth--;
    else if (depth === 0 && code.startsWith(token, i)) found = { start: i, end: i + token.length };
  }
  return found;
}

/** Splits at top-level commas; with `stopAtClose`, stops at an unmatched `)` (end of an argument list). */
function splitTopLevel(text: string, stopAtClose: boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ('([{<'.includes(ch)) depth++;
    else if (')]}>'.includes(ch)) {
      if (depth === 0 && stopAtClose) return [...parts, text.slice(start, i)];
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
      if (stopAtClose) return parts;
    }
  }
  return [...parts, text.slice(start)];
}
