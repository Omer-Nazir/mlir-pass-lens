import { isRecord } from '../typeGuards';
import { color, parseTokenColors, type TokenColorRule } from './tokenColors';

/**
 * The scopes each shorthand of `editor.tokenColorCustomizations` stands for,
 * as the editor reads them; its `keyword - keyword.operator` is read as
 * `keyword`, which MLIR grammars only use in that sense.
 */
const SHORTHANDS: Readonly<Record<string, string>> = {
  comments: 'comment, punctuation.definition.comment',
  strings: 'string, meta.embedded.assembly',
  keywords: 'keyword, storage, storage.type',
  numbers: 'constant.numeric',
  types: 'entity.name.type, entity.name.class, support.type, support.class',
  functions: 'entity.name.function, support.function',
  variables: 'variable, entity.name.variable',
};

/**
 * The rules `editor.tokenColorCustomizations` adds to the theme `themeId`:
 * the ones for every theme, then the ones in its `[theme]` section.
 */
export function customizationRules(setting: unknown, themeId: string): TokenColorRule[] {
  if (!isRecord(setting)) return [];
  const section = setting[`[${themeId}]`];
  return [...sectionRules(setting), ...sectionRules(section)];
}

function sectionRules(section: unknown): TokenColorRule[] {
  if (!isRecord(section)) return [];
  const entries: unknown[] = [];
  for (const [key, scope] of Object.entries(SHORTHANDS)) {
    const value = section[key];
    if (color(value)) entries.push({ scope, settings: { foreground: value } });
    else if (isRecord(value)) entries.push({ scope, settings: value });
  }
  return [...parseTokenColors(entries), ...parseTokenColors(section['textMateRules'])];
}
