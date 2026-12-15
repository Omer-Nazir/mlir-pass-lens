import { levelColors, tintShade } from '../ui/nav/levelColors';
import type { Mark } from '../core/nav/selection';

export type ThemeKind = 'dark' | 'light';

/** The focus's own colour: its outline also while another node is selected. */
export const FOCUS_FOREGROUND = 'var(--vscode-mlirPassLens-focusForeground)';

/**
 * A node's colours by how it stands to the selected node: the selected one
 * in the focus colours, its producers, consumers and loop nodes in the text
 * view's at their level, and any other node in the editor's.
 */
export function nodeColors(
  mark: Mark | undefined,
  theme: ThemeKind,
): { background: string; foreground: string } {
  if (mark?.role === 'selected') {
    return {
      background: 'var(--vscode-mlirPassLens-focusBackground)',
      foreground: FOCUS_FOREGROUND,
    };
  }
  if (mark) return levelColors(mark.role, tintShade(mark.level, mark.steps), theme);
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
