import type { RemainingIr } from './navState';

/** One line of the navigation document. Source lines are dump-relative. */
type NavLine =
  /** The first line in gaps mode, which a hidden run at the top of the dump folds under. */
  | { kind: 'header' }
  /** A visible source line. */
  | { kind: 'source'; source: number }
  /** A source line inside a gap (gaps mode only): in the document, folded away. */
  | { kind: 'hidden'; source: number };

/**
 * A gap: a run of hidden lines folded under the line just above it, which
 * stays on screen and carries the `⋯ 42 lines` summary. A fold always keeps
 * its first line on screen, so a run at the top of the dump folds under the
 * header line instead.
 */
interface Gap {
  /** Document line of the fold's first line (the line above the hidden run, or the header). */
  line: number;
  /** Last hidden document line; `end - line` lines are folded. */
  end: number;
}

export interface RenderedView {
  lines: NavLine[];
  text: string;
  gaps: Gap[];
  /** Document line of each source line that is in the document. */
  docLineOf: Map<number, number>;
}

/** The header line of a gaps-mode document. */
export const NAV_HEADER = '// Navigation view';

/**
 * Lays out the document: source lines in their original order
 * and indentation. In gaps mode the document is a header line and then the
 * whole dump, whatever is shown, so changing what is shown never changes the
 * text: hidden runs become gaps that the view folds. In hidden mode the
 * hidden lines are left out, and `leading` lines (alias definitions) come first.
 */
export function renderView(
  source: readonly string[],
  visible: ReadonlySet<number>,
  mode: RemainingIr,
  leading: readonly number[] = [],
): RenderedView {
  const lines: NavLine[] = [];
  const gaps: Gap[] = [];
  const docLineOf = new Map<number, number>();
  if (mode === 'hidden') {
    const first = new Set(leading);
    const texts: string[] = [];
    const add = (i: number): void => {
      docLineOf.set(i, lines.length);
      lines.push({ kind: 'source', source: i });
      texts.push(source[i]!);
    };
    leading.forEach(add);
    for (let i = 0; i < source.length; i++) if (visible.has(i) && !first.has(i)) add(i);
    return { lines, text: texts.join('\n'), gaps, docLineOf };
  }
  lines.push({ kind: 'header' });
  for (let i = 0; i < source.length; i++) {
    docLineOf.set(i, i + 1);
    lines.push({ kind: visible.has(i) ? 'source' : 'hidden', source: i });
  }
  let i = 0;
  while (i < source.length) {
    if (visible.has(i)) {
      i++;
      continue;
    }
    // Folded under the document line above the run (the header for a run at the top).
    const line = i;
    while (i < source.length && !visible.has(i)) i++;
    gaps.push({ line, end: i });
  }
  // In gaps mode the text is the header and the whole source whatever is shown: join it once.
  return { lines, text: wholeText(source), gaps, docLineOf };
}

const wholeTexts = new WeakMap<readonly string[], string>();

function wholeText(source: readonly string[]): string {
  let text = wholeTexts.get(source);
  if (text === undefined) wholeTexts.set(source, (text = [NAV_HEADER, ...source].join('\n')));
  return text;
}

/** `⋯ 42 lines`, the summary a folded gap shows. */
export function gapSummary(count: number): string {
  return `⋯ ${count} ${count === 1 ? 'line' : 'lines'}`;
}

/** The document line of a source line if it is shown (in the document and not inside a gap). */
export function shownDocLine(view: RenderedView, source: number): number | undefined {
  const doc = view.docLineOf.get(source);
  return doc !== undefined && view.lines[doc]?.kind === 'source' ? doc : undefined;
}

/** The source line a document line shows (also inside a gap); none for the header. */
export function sourceAt(view: RenderedView, docLine: number): number | undefined {
  const line = view.lines[docLine];
  return line && line.kind !== 'header' ? line.source : undefined;
}
