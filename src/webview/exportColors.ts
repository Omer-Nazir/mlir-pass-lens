import type { ExportBackground } from '../core/graph/graphMessages';
import type { ThemeKind } from './nodeColors';

/**
 * The theme colours a drawn graph uses, for exporting it in the kind of theme
 * VS Code is not in: a page knows only the current theme's. The editor's are
 * those of VS Code's default themes, the extension's own their defaults in
 * package.json.
 */
export const THEME_COLORS: Record<ThemeKind, Readonly<Record<string, string>>> = {
  light: {
    '--vscode-editor-background': '#ffffff',
    '--vscode-editor-foreground': '#3b3b3b',
    '--vscode-descriptionForeground': '#717171',
    '--vscode-focusBorder': '#005fb8',
    '--vscode-editorHoverWidget-background': '#f8f8f8',
    '--vscode-editorHoverWidget-foreground': '#3b3b3b',
    '--vscode-editorHoverWidget-border': '#c8c8c8',
    '--vscode-mlirPassLens-focusBackground': '#1a7f3726',
    '--vscode-mlirPassLens-focusForeground': '#1a7f37',
    '--vscode-mlirPassLens-groupMark': '#000000',
    '--vscode-mlirPassLens-modifiedLine': '#b07a45',
  },
  dark: {
    '--vscode-editor-background': '#1f1f1f',
    '--vscode-editor-foreground': '#cccccc',
    '--vscode-descriptionForeground': '#9d9d9d',
    '--vscode-focusBorder': '#0078d4',
    '--vscode-editorHoverWidget-background': '#202020',
    '--vscode-editorHoverWidget-foreground': '#cccccc',
    '--vscode-editorHoverWidget-border': '#454545',
    '--vscode-mlirPassLens-focusBackground': '#3fb95030',
    '--vscode-mlirPassLens-focusForeground': '#3fb950',
    '--vscode-mlirPassLens-groupMark': '#ffffff',
    '--vscode-mlirPassLens-modifiedLine': '#c4905f',
  },
};

/**
 * How to draw an export: the theme kind, and the colours to set for it. The
 * current theme's own kind needs none, so its colours are kept; so does a
 * transparent one, which is the graph as on screen without its background.
 */
export function exportColors(
  background: ExportBackground,
  current: ThemeKind,
): { kind: ThemeKind; colors: Readonly<Record<string, string>> } {
  const kind = background === 'transparent' ? current : background;
  return { kind, colors: kind === current ? {} : THEME_COLORS[kind] };
}
