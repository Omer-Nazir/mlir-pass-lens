import type { Role } from '../core/nav/dataflow';
import { hasLevel } from '../ui/nav/badgeText';
import { levelColors, shadeOf } from '../ui/nav/levelColors';

export type ThemeKind = 'dark' | 'light';

/**
 * A node's tint as the text view paints its line: producers and consumers
 * fade with their level; the focus and related ops use the theme's colours.
 */
export function nodeColors(
  tint: { role: Role; level: number | undefined },
  theme: ThemeKind,
): { background: string; foreground: string } {
  const { role } = tint;
  if (hasLevel(role)) return levelColors(role, shadeOf(tint.level), theme);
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
