import type { TokenColorRule } from './tokenColors';

/** The kinds of colour theme, as the editor tells them apart. */
export type ThemeKind = 'dark' | 'light' | 'highContrast' | 'highContrastLight';

/**
 * Token colours of VS Code's default theme of each kind, for the scopes MLIR
 * grammars use: what a theme whose own files cannot be read (one installed on
 * the local side of a remote window) is coloured with. Each scope's colour is
 * the one the whole theme, includes and all, gives it.
 */
export const DEFAULT_TOKEN_COLORS: Readonly<Record<ThemeKind, readonly TokenColorRule[]>> = {
  // Dark 2026
  dark: rules({
    comment: '#8b949e',
    string: '#a5d6ff',
    'constant.character.escape': '#d7ba7d',
    'constant.numeric': '#b5cea8',
    'constant.language': '#569cd6',
    keyword: '#ff7b72',
    'keyword.control': '#C586C0',
    'keyword.operator': '#d4d4d4',
    storage: '#ff7b72',
    'storage.type': '#ff7b72',
    'entity.name.function': '#d2a8ff',
    'support.function': '#DCDCAA',
    'entity.name.type': '#4EC9B0',
    'support.type': '#4EC9B0',
    variable: '#ffa657',
    'variable.other.enummember': '#79c0ff',
    'variable.other.constant': '#79c0ff',
  }),
  // Light 2026
  light: rules({
    comment: '#6e7781',
    string: '#0a3069',
    'constant.character.escape': '#EE0000',
    'constant.numeric': '#098658',
    'constant.language': '#0000ff',
    keyword: '#cf222e',
    'keyword.control': '#AF00DB',
    'keyword.operator': '#000000',
    storage: '#cf222e',
    'storage.type': '#cf222e',
    'entity.name.function': '#8250df',
    'support.function': '#795E26',
    'entity.name.type': '#267f99',
    'support.type': '#267f99',
    variable: '#953800',
    'variable.other.enummember': '#0550ae',
    'variable.other.constant': '#0550ae',
  }),
  // Default High Contrast
  highContrast: rules({
    comment: '#7ca668',
    string: '#ce9178',
    'constant.character.escape': '#569cd6',
    'constant.numeric': '#b5cea8',
    'constant.language': '#569cd6',
    keyword: '#569cd6',
    'keyword.control': '#C586C0',
    'keyword.operator': '#d4d4d4',
    storage: '#569cd6',
    'storage.type': '#569cd6',
    'entity.name.function': '#DCDCAA',
    'support.function': '#DCDCAA',
    'entity.name.type': '#4EC9B0',
    'support.type': '#4EC9B0',
    variable: '#9CDCFE',
    'variable.other.enummember': '#9CDCFE',
    'variable.other.constant': '#9CDCFE',
  }),
  // Default High Contrast Light
  highContrastLight: rules({
    comment: '#515151',
    string: '#0F4A85',
    'constant.character.escape': '#EE0000',
    'constant.numeric': '#096d48',
    'constant.language': '#0F4A85',
    keyword: '#0F4A85',
    'keyword.control': '#b5200d',
    'keyword.operator': '#000000',
    storage: '#0F4A85',
    'storage.type': '#0F4A85',
    'entity.name.function': '#5e2cbc',
    'support.function': '#5e2cbc',
    'entity.name.type': '#185E73',
    'support.type': '#185E73',
    variable: '#001080',
    'variable.other.enummember': '#02715D',
    'variable.other.constant': '#02715D',
  }),
};

function rules(colors: Readonly<Record<string, string>>): TokenColorRule[] {
  return Object.entries(colors).map(([scope, foreground]) => ({
    selectors: [[scope]],
    foreground,
  }));
}
