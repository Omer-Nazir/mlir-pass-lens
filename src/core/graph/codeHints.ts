import type { StyledRun } from '../highlight/styledText';

/** A hint in a node's code: shown before the character at `column`, but no part of the text. */
export interface CodeHint {
  /** Counted from the code's first line. */
  line: number;
  column: number;
  text: string;
}

/** What a line of code is drawn from: a run of its text, or a hint between two. */
export type CodePiece = StyledRun | { hint: string };

/** Each line's runs with its hints between them; a run with a hint inside is cut in two. */
export function withHints(
  lines: readonly (readonly StyledRun[])[],
  hints: readonly CodeHint[],
): CodePiece[][] {
  return lines.map((runs, i) => {
    const waiting = hints.filter((h) => h.line === i).sort((a, b) => a.column - b.column);
    const pieces: CodePiece[] = [];
    let at = 0;
    for (const run of runs) {
      let rest = run.text;
      while (waiting.length > 0 && waiting[0]!.column < at + rest.length) {
        const { column, text } = waiting.shift()!;
        const before = rest.slice(0, column - at);
        if (before !== '') pieces.push({ ...run, text: before });
        pieces.push({ hint: text });
        rest = rest.slice(before.length);
        at += before.length;
      }
      pieces.push({ ...run, text: rest });
      at += rest.length;
    }
    for (const { text } of waiting) pieces.push({ hint: text });
    return pieces;
  });
}
