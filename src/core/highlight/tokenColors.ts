import { isRecord } from '../typeGuards';

/** One rule of a theme's `tokenColors`: the scopes it is for, and what it sets. */
export interface TokenColorRule {
  /** Each selector is a scope path, outermost first: `meta.embedded string` is two. */
  selectors: readonly (readonly string[])[];
  foreground?: string;
  /** Words from `italic bold underline strikethrough`; empty clears what a wider rule set. */
  fontStyle?: string;
}

/** How a token looks; anything unset is the editor's plain text. */
export interface TokenStyle {
  foreground?: string;
  bold?: true;
  italic?: true;
  underline?: true;
  strikethrough?: true;
}

/** Rules from a theme's `tokenColors` or a `textMateRules` setting; malformed entries are skipped. */
export function parseTokenColors(value: unknown): TokenColorRule[] {
  if (!Array.isArray(value)) return [];
  const out: TokenColorRule[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || !isRecord(entry['settings'])) continue;
    const settings = entry['settings'];
    const foreground = color(settings['foreground']);
    const fontStyle = typeof settings['fontStyle'] === 'string' ? settings['fontStyle'] : undefined;
    if (foreground === undefined && fontStyle === undefined) continue;
    // A rule without a scope sets the editor's defaults: plain text already has them.
    const selectors = parseSelectors(entry['scope']);
    if (selectors.length === 0) continue;
    out.push({
      selectors,
      ...(foreground !== undefined && { foreground }),
      ...(fontStyle !== undefined && { fontStyle }),
    });
  }
  return out;
}

/** The colour a setting names, if it is a hex colour; nothing else reaches the page. */
export function color(value: unknown): string | undefined {
  return typeof value === 'string' &&
    /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)
    ? value
    : undefined;
}

function parseSelectors(scope: unknown): string[][] {
  const texts = typeof scope === 'string' ? scope.split(',') : Array.isArray(scope) ? scope : [];
  const out: string[][] = [];
  for (const text of texts) {
    if (typeof text !== 'string') continue;
    const path = text
      .trim()
      .split(/\s+/)
      .filter((p) => p !== '');
    // Exclusions and child selectors are rare in token colours: such a rule is left out.
    if (path.length > 0 && !path.some((p) => p === '-' || p === '>' || p.startsWith('-')))
      out.push(path);
  }
  return out;
}

/**
 * The style of a token in `scopes` (outermost first). Each scope, outer to
 * inner, takes the most specific rule for it (the longest matching name,
 * then the longest path; a later rule wins a tie), and sets what that rule
 * sets over what the scopes around it set: as the editor does.
 */
export function styleOf(rules: readonly TokenColorRule[], scopes: readonly string[]): TokenStyle {
  let foreground: string | undefined;
  let fontStyle: string | undefined;
  for (let i = 0; i < scopes.length; i++) {
    const found = bestFor(rules, scopes, i);
    if (found.foreground !== undefined) foreground = found.foreground;
    if (found.fontStyle !== undefined) fontStyle = found.fontStyle;
  }
  const words = new Set((fontStyle ?? '').split(/\s+/));
  return {
    ...(foreground !== undefined && { foreground }),
    ...(words.has('bold') && { bold: true }),
    ...(words.has('italic') && { italic: true }),
    ...(words.has('underline') && { underline: true }),
    ...(words.has('strikethrough') && { strikethrough: true }),
  };
}

/** The foreground and font style of the best rules for `scopes[at]`, each found on its own. */
function bestFor(
  rules: readonly TokenColorRule[],
  scopes: readonly string[],
  at: number,
): { foreground?: string; fontStyle?: string } {
  let foreground: { score: number[]; value: string } | undefined;
  let fontStyle: { score: number[]; value: string } | undefined;
  for (const rule of rules) {
    let score: number[] | undefined;
    for (const selector of rule.selectors) {
      const s = selectorScore(selector, scopes, at);
      if (s && (!score || compare(s, score) > 0)) score = s;
    }
    if (!score) continue;
    // Equal scores: the later rule wins.
    if (rule.foreground !== undefined && (!foreground || compare(score, foreground.score) >= 0))
      foreground = { score, value: rule.foreground };
    if (rule.fontStyle !== undefined && (!fontStyle || compare(score, fontStyle.score) >= 0))
      fontStyle = { score, value: rule.fontStyle };
  }
  return {
    ...(foreground && { foreground: foreground.value }),
    ...(fontStyle && { fontStyle: fontStyle.value }),
  };
}

/**
 * How well `selector` names `scopes[at]`: its last part must be that scope or
 * a prefix of it at a dot, and its other parts must name scopes around it, in
 * order. Undefined when it does not match.
 */
function selectorScore(
  selector: readonly string[],
  scopes: readonly string[],
  at: number,
): number[] | undefined {
  const last = selector[selector.length - 1]!;
  if (!prefixOf(last, scopes[at]!)) return undefined;
  let outer = at - 1;
  for (let p = selector.length - 2; p >= 0; p--) {
    while (outer >= 0 && !prefixOf(selector[p]!, scopes[outer]!)) outer--;
    if (outer < 0) return undefined;
    outer--;
  }
  return [last.split('.').length, selector.length - 1];
}

function prefixOf(selector: string, scope: string): boolean {
  return scope === selector || scope.startsWith(selector + '.');
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}
