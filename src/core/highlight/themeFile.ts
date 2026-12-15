import { isRecord } from '../typeGuards';
import { parseJsonc } from './jsonc';
import { parseTokenColors, type TokenColorRule } from './tokenColors';

/**
 * What one colour theme file gives for tokens: its rules, and the files it
 * builds on (`include`, and `tokenColors` when that names a file), relative
 * to it. The included file's rules come first.
 */
export interface ThemeFile {
  include?: string;
  tokenColorsFile?: string;
  rules: TokenColorRule[];
}

/** Undefined when the text is not a theme. */
export function parseThemeFile(text: string): ThemeFile | undefined {
  const json = parseJsonc(text);
  if (!isRecord(json)) return undefined;
  const include = json['include'];
  const tokenColors = json['tokenColors'];
  return {
    ...(typeof include === 'string' && { include }),
    ...(typeof tokenColors === 'string' && { tokenColorsFile: tokenColors }),
    rules: parseTokenColors(tokenColors),
  };
}
