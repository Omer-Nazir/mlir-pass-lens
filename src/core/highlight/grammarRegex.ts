/**
 * Grammars are written for Oniguruma; most of their patterns mean the same in
 * JavaScript. `\h` is rewritten; a pattern with something JavaScript would
 * read differently without saying so (`\G`, `\A`, `\z`, `\p{..}`, atomic or
 * flag groups) gives undefined, as does one it cannot compile.
 */
export function toJsRegExp(source: string): RegExp | undefined {
  let out = '';
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '\\') {
      const next = source[i + 1];
      if (next === undefined) return undefined;
      i++;
      if (UNSUPPORTED_ESCAPES.has(next)) return undefined;
      if (next === 'h') out += inClass ? '0-9a-fA-F' : '[0-9a-fA-F]';
      else if (next === 'H' && !inClass) out += '[^0-9a-fA-F]';
      else out += c + next;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
    } else if (c === '[') {
      inClass = true;
      out += c;
      if (source[i + 1] === '^') out += source[++i]!;
      // A `]` first in a class is a member, not its end.
      if (source[i + 1] === ']') {
        out += '\\]';
        i++;
      }
      continue;
    } else if (c === '(' && source[i + 1] === '?' && /^[>imx-]/.test(source[i + 2] ?? '')) {
      return undefined;
    }
    out += c;
  }
  try {
    // d: the start and end of each captured group, for its scope.
    return new RegExp(out, 'dg');
  } catch {
    return undefined;
  }
}

const UNSUPPORTED_ESCAPES = new Set(['G', 'A', 'z', 'Z', 'K', 'p', 'P', 'R', 'X', 'O']);
