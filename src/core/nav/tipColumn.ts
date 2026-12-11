/** A symbol name: `@name` or `@"quoted name"`. */
const SYMBOL = /@(?:"(?:[^"\\]|\\.)*"|[\w$.-]+)/g;

/**
 * Where a line's argument tips go: right after the symbol the arguments
 * belong to (`@f` in `func.func @f(%a: f32)`), else at the start of the
 * line's text (a block label, or a header line holding only arguments).
 */
export function tipColumn(text: string, firstArgument: number): number {
  let end: number | undefined;
  for (const match of text.matchAll(SYMBOL)) {
    const after = (match.index ?? 0) + match[0].length;
    if (after > firstArgument) break;
    end = after;
  }
  return end ?? text.length - text.trimStart().length;
}
