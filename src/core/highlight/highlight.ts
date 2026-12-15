import { type Grammar, tokenize } from './grammar';
import type { StyledRun, StyledText } from './styledText';
import { styleOf, type TokenColorRule, type TokenStyle } from './tokenColors';

/** `text` coloured by `grammar` with `rules`: neighbouring tokens that look the same share a run. */
export function highlight(
  grammar: Grammar,
  rules: readonly TokenColorRule[],
  text: string,
): StyledText {
  const lines = text.split('\n');
  const tokens = tokenize(grammar, lines);
  const styles: TokenStyle[] = [];
  const styleIndex = new Map<string, number | undefined>();
  const indexOf = (scopes: readonly string[]): number | undefined => {
    const key = scopes.join(' ');
    if (styleIndex.has(key)) return styleIndex.get(key);
    const style = styleOf(rules, scopes);
    let index: number | undefined;
    if (Object.keys(style).length > 0) {
      const same = JSON.stringify(style);
      index = styles.findIndex((s) => JSON.stringify(s) === same);
      if (index < 0) index = styles.push(style) - 1;
    }
    styleIndex.set(key, index);
    return index;
  };
  return {
    styles,
    lines: lines.map((line, i) => {
      const runs: StyledRun[] = [];
      for (const token of tokens[i] ?? []) {
        const style = indexOf(token.scopes);
        const text = line.slice(token.start, token.end);
        const last = runs[runs.length - 1];
        if (last && last.style === style) last.text += text;
        else runs.push(style === undefined ? { text } : { text, style });
      }
      return runs;
    }),
  };
}
