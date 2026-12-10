import type { RemainingIr } from './navState';

/** One line of the navigation document. Source lines are dump-relative. */
type NavLine =
  /** A visible source line. */
  | { kind: 'source'; source: number }
  /** A source line inside a gap (gaps mode only). */
  | { kind: 'hidden'; source: number }
  /** The `⋯ 42 lines` summary that a gap folds to. */
  | { kind: 'gap'; start: number; end: number };

interface Gap {
  /** Document line of the summary; the hidden lines follow it. */
  line: number;
  /** Number of hidden lines. */
  count: number;
}

export interface RenderedView {
  lines: NavLine[];
  text: string;
  gaps: Gap[];
  /** Document line of each source line that is in the document. */
  docLineOf: Map<number, number>;
}

/**
 * Lays out the document (SPEC §5.2): source lines in their original order
 * and indentation. In gaps mode each run of hidden lines becomes a gap, a
 * summary line followed by the hidden lines, which the view folds. In
 * hidden mode the hidden lines are left out, and `leading` lines (alias
 * definitions) come first.
 */
export function renderView(
  source: readonly string[],
  visible: ReadonlySet<number>,
  mode: RemainingIr,
  leading: readonly number[] = [],
): RenderedView {
  const lines: NavLine[] = [];
  const gaps: Gap[] = [];
  if (mode === 'hidden') {
    const first = new Set(leading);
    for (const line of leading) lines.push({ kind: 'source', source: line });
    for (let i = 0; i < source.length; i++) {
      if (visible.has(i) && !first.has(i)) lines.push({ kind: 'source', source: i });
    }
  } else {
    let i = 0;
    while (i < source.length) {
      if (visible.has(i)) {
        lines.push({ kind: 'source', source: i++ });
        continue;
      }
      const start = i;
      while (i < source.length && !visible.has(i)) i++;
      gaps.push({ line: lines.length, count: i - start });
      lines.push({ kind: 'gap', start, end: i - 1 });
      for (let k = start; k < i; k++) lines.push({ kind: 'hidden', source: k });
    }
  }
  const docLineOf = new Map<number, number>();
  const text = lines
    .map((line, doc) => {
      if (line.kind === 'gap') return gapSummary(source, line.start, line.end);
      docLineOf.set(line.source, doc);
      return source[line.source]!;
    })
    .join('\n');
  return { lines, text, gaps, docLineOf };
}

/** `⋯ 42 lines`, indented like the first hidden line so it sits in place. */
function gapSummary(source: readonly string[], start: number, end: number): string {
  const indent = /^\s*/.exec(source[start] ?? '')![0];
  const count = end - start + 1;
  return `${indent}⋯ ${count} ${count === 1 ? 'line' : 'lines'}`;
}

/** The document line of a source line if it is shown (in the document and not inside a gap). */
export function shownDocLine(view: RenderedView, source: number): number | undefined {
  const doc = view.docLineOf.get(source);
  return doc !== undefined && view.lines[doc]?.kind === 'source' ? doc : undefined;
}

/** The source line a document line shows (also inside a gap); undefined on a gap summary. */
export function sourceAt(view: RenderedView, docLine: number): number | undefined {
  const line = view.lines[docLine];
  return line && line.kind !== 'gap' ? line.source : undefined;
}
