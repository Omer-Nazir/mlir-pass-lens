import { isLocDefinition, locationSpans } from '../dump/locations';

/** One line of the navigation document. Source lines are dump-relative. */
type NavLine =
  /** The first line, which a hidden run at the top of the dump folds under. */
  | { kind: 'header' }
  /** A visible source line. */
  | { kind: 'source'; source: number }
  /** A source line inside a gap: in the document, folded away. */
  | { kind: 'hidden'; source: number };

/**
 * A gap: a run of hidden lines folded under the line just above it, which
 * stays on screen and carries the `⋯ 42 lines` summary. A fold always keeps
 * its first line on screen, so a run at the top of the dump folds under the
 * header line instead.
 */
export interface Gap {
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

/** The header line of a navigation document. */
export const NAV_HEADER = '// Navigation view';

/**
 * Lays out the document: a header line and then the whole dump, whatever is
 * shown, so changing what is shown never changes the text: hidden runs
 * become gaps that the view folds.
 */
export function renderView(source: readonly string[], visible: ReadonlySet<number>): RenderedView {
  const lines: NavLine[] = [];
  const docLineOf = new Map<number, number>();
  lines.push({ kind: 'header' });
  for (let i = 0; i < source.length; i++) {
    docLineOf.set(i, i + 1);
    lines.push({ kind: visible.has(i) ? 'source' : 'hidden', source: i });
  }
  const gaps = gapsOf(foldableLines(source.length, source[source.length - 1] === ''), (line) =>
    visible.has(line),
  );
  // The text is the header and the whole source whatever is shown: join it once.
  return { lines, text: wholeText(source), gaps, docLineOf };
}

/**
 * The source lines a gap may cover: all but an empty last line, the one after
 * the text's final newline. VS Code can't fold it: a fold made from a selection
 * that ends at the start of a line leaves that line out. A gap that counted it
 * would never look folded, and after a window reload the view would take its
 * folds for lost and make them all again.
 */
function foldableLines(count: number, endsEmpty: boolean): number {
  return endsEmpty ? count - 1 : count;
}

/** The gaps for the source lines not shown. */
function gapsOf(count: number, isShown: (line: number) => boolean): Gap[] {
  const gaps: Gap[] = [];
  let i = 0;
  while (i < count) {
    if (isShown(i)) {
      i++;
      continue;
    }
    // Folded under the document line above the run (the header for a run at the top).
    const line = i;
    while (i < count && !isShown(i)) i++;
    gaps.push({ line, end: i });
  }
  return gaps;
}

/** The location text of a dump: what a view hides when it shows no locations. */
export interface LocationText {
  /** Each `loc(...)` after an op or argument, on its source line. */
  spans: { line: number; start: number; end: number }[];
  /** The lines that only define a `#loc` alias. */
  aliasLines: Set<number>;
}

const locationTexts = new WeakMap<readonly string[], LocationText>();

export function locationText(source: readonly string[]): LocationText {
  let text = locationTexts.get(source);
  if (text) return text;
  text = { spans: [], aliasLines: new Set() };
  for (const [line, code] of source.entries()) {
    if (!code.includes('loc')) continue;
    if (isLocDefinition(code)) text.aliasLines.add(line);
    else for (const span of locationSpans(code)) text.spans.push({ line, ...span });
  }
  locationTexts.set(source, text);
  return text;
}

/**
 * The gaps of a view without its location aliases, which a shown line can
 * otherwise bring along: those and what `collapsed` leaves out.
 */
export function gapsWithoutAliases(
  view: RenderedView,
  { aliasLines }: LocationText,
  collapsed: boolean,
): Gap[] {
  // The document is the header and then the source, line by line.
  return gapsOf(
    foldableLines(view.lines.length - 1, view.text.endsWith('\n')),
    (line) => !aliasLines.has(line) && (!collapsed || view.lines[line + 1]!.kind === 'source'),
  );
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
