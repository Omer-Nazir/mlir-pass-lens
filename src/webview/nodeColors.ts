import type { Tint } from '../core/nav/nodeTint';
import { hasLevel } from '../ui/nav/badgeText';
import { levelColors, tintShade } from '../ui/nav/levelColors';

export type ThemeKind = 'dark' | 'light';

/**
 * A node's tint as the text view paints its line: producers and consumers
 * fade with their level; the focus and related ops use the theme's colours,
 * and a node off the data's path through an opened region the editor's.
 */
export function nodeColors(
  tint: Tint,
  theme: ThemeKind,
): { background: string; foreground: string } {
  const { role } = tint;
  if (hasLevel(role)) return levelColors(role, tintShade(tint.level, tint.steps), theme);
  if (role === 'plain') {
    return {
      background: 'var(--vscode-editor-background)',
      foreground: 'var(--vscode-descriptionForeground)',
    };
  }
  return {
    background: `var(--vscode-mlirPassLens-${role}Background)`,
    foreground: `var(--vscode-mlirPassLens-${role}Foreground)`,
  };
}

/** The theme kind from the classes VS Code puts on a webview's body. */
export function themeKind(bodyClasses: readonly string[]): ThemeKind {
  return bodyClasses.includes('vscode-light') || bodyClasses.includes('vscode-high-contrast-light')
    ? 'light'
    : 'dark';
}
