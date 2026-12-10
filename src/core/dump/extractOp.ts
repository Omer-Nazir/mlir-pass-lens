import { opNameOfLine, type Scope } from './header';
import { stringLiteralEnd } from './stringLiteral';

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

/**
 * The op's own symbol is the first `@` on its line (`func.func private @f(`);
 * later ones are references in operands or attributes. Of the matching ops,
 * the shallowest wins, so a nested op with the same name and symbol (a kernel
 * `@main` inside a `gpu.module`) never shadows the direct child.
 */
function extractLines(lines: readonly string[], scope: Scope): string[] | undefined {
  const symbol =
    scope.symbol === undefined
      ? undefined
      : new RegExp(
          `^[^@]*@(?:${escapeRegex(scope.symbol)}|"${escapeRegex(scope.symbol)}")(?![\\w$.-])`,
        );
  let start = -1;
  let startDepth = Infinity;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (
      depth < startDepth &&
      opNameOfLine(line.trimStart()) === scope.opName &&
      (symbol === undefined || symbol.test(line))
    ) {
      start = i;
      startDepth = depth;
    }
    depth += braceDelta(line);
  }
  if (start < 0) return undefined;
  const end = statementEnd(lines, start);
  const indent = leadingSpaces(lines[start]!);
  return lines.slice(start, end + 1).map((l) => l.slice(Math.min(indent, leadingSpaces(l))));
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
    if (ch === '"') i = stringLiteralEnd(line, i);
    else if (ch === '{') delta++;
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
