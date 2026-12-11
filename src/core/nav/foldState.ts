/** Document lines on screen, first and last inclusive. Folded lines are left out, so a fold splits a span. */
interface LineSpan {
  start: number;
  end: number;
}

/**
 * Whether a gap's fold is closed, judged from the lines on screen: there is
 * no API for fold state, but folded lines never appear on screen. Undefined
 * when the lines on screen don't tell: the gap is off screen, or its first
 * line is the last one on screen and more of the document follows.
 */
export function gapFolded(
  gap: { line: number; end: number },
  onScreen: readonly LineSpan[],
  lastLine: number,
): boolean | undefined {
  // A hidden line on screen: the fold is open.
  if (onScreen.some((s) => s.start <= gap.end && s.end > gap.line)) return false;
  const at = onScreen.findIndex((s) => s.end === gap.line);
  if (at === -1) return undefined;
  // A span that stops at the gap's line with more on screen after it: the lines in between are folded.
  // At the end of the document nothing can follow, so stopping there means folded too.
  return at < onScreen.length - 1 || gap.end === lastLine ? true : undefined;
}
