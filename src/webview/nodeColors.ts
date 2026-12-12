import { levelColors } from '../ui/nav/levelColors';
import type { Mark } from './selection';

export type ThemeKind = 'dark' | 'light';

/**
 * A node's colours by how it stands to the selected node: the selected one
 * in the focus colours, its producers and consumers as the text view's
 * nearest level, and any other node in the editor's.
 */
export function nodeColors(
  mark: Mark | undefined,
  theme: ThemeKind,
): { background: string; foreground: string } {
  if (mark === 'producer' || mark === 'consumer') return levelColors(mark, 1, theme);
  if (mark === 'selected') {
    return {
      background: 'var(--vscode-mlirPassLens-focusBackground)',
      foreground: 'var(--vscode-mlirPassLens-focusForeground)',
    };
  }
  return {
    background: 'var(--vscode-editor-background)',
    foreground: 'var(--vscode-descriptionForeground)',
  };
}

/** The theme kind from the classes VS Code puts on a webview's body. */
export function themeKind(bodyClasses: readonly string[]): ThemeKind {
  return bodyClasses.includes('vscode-light') || bodyClasses.includes('vscode-high-contrast-light')
    ? 'light'
    : 'dark';
}
