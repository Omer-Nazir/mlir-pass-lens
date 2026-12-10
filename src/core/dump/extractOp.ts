import type { Scope } from './header';

/**
 * Extracts the text of the op with this name and symbol from a dump of an
 * enclosing scope, following each scope of `path` in turn (outermost first),
 * and dedents it so it reads like a dump of that op on its own. Undefined
 * when any level isn't found.
 */
export function extractOp(text: string, path: readonly Scope[]): string | undefined {
  let lines = text.split('\n');
  for (const scope of path) {
    const found = extractLines(lines, scope);
    if (!found) return undefined;
    lines = found;
  }
  return lines.join('\n') + '\n';
}

function extractLines(lines: readonly string[], scope: Scope): string[] | undefined {
  const start = lines.findIndex((line) => opLineMatches(line, scope));
  if (start < 0) return undefined;
  const end = statementEnd(lines, start);
  const indent = /^\s*/.exec(lines[start]!)![0].length;
  return lines.slice(start, end + 1).map((l) => l.slice(Math.min(indent, leadingSpaces(l))));
}

function opLineMatches(line: string, scope: Scope): boolean {
  const body = line.trimStart().replace(/^(?:%[^=]*=\s*)/, '');
  const names = scope.opName === 'builtin.module' ? ['builtin.module', 'module'] : [scope.opName];
  const name =
    names.find((n) => body.startsWith(n) && /^[\s({<]|^$/.test(body.slice(n.length))) ??
    names.find((n) => body.startsWith(`"${n}"`));
  if (name === undefined) return false;
  if (scope.symbol === undefined) return true;
  const symbol = escapeRegex(scope.symbol);
  return new RegExp(`@(?:${symbol}|"${symbol}")(?![\\w$.-])`).test(line);
}

/** Last line of the statement starting at `start`: its matching `}` if it opens a region. */
function statementEnd(lines: readonly string[], start: number): number {
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    depth += braceDelta(lines[i]!);
    if (depth <= 0) return i;
  }
  return lines.length - 1;
}

function braceDelta(line: string): number {
  let delta = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      for (i++; i < line.length && line[i] !== '"'; i++) if (line[i] === '\\') i++;
    } else if (ch === '{') delta++;
    else if (ch === '}') delta--;
  }
  return delta;
}

function leadingSpaces(line: string): number {
  return /^\s*/.exec(line)![0].length;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
