import { describe, expect, it } from 'vitest';
import { levelColors } from '../../src/ui/nav/levelColors';
import { nodeColors, themeKind } from '../../src/webview/nodeColors';

describe('nodeColors', () => {
  it('shades producers and consumers by level, as the text view does', () => {
    expect(nodeColors({ role: 'producer', level: 2 }, 'dark')).toEqual(
      levelColors('producer', 2, 'dark'),
    );
    expect(nodeColors({ role: 'consumer', level: 9 }, 'light')).toEqual(
      levelColors('consumer', 5, 'light'),
    );
  });

  it('uses the theme colours of the focus and related ops', () => {
    expect(nodeColors({ role: 'focus', level: undefined }, 'dark')).toEqual({
      background: 'var(--vscode-mlirPassLens-focusBackground)',
      foreground: 'var(--vscode-mlirPassLens-focusForeground)',
    });
  });

  it('fades a step into a region from its level, and leaves an unmarked node in editor colours', () => {
    expect(nodeColors({ role: 'consumer', level: 1, steps: [2] }, 'dark')).toEqual(
      levelColors('consumer', 1.5, 'dark'),
    );
    expect(nodeColors({ role: 'plain', level: undefined }, 'dark').background).toBe(
      'var(--vscode-editor-background)',
    );
  });

  it('reads the theme kind from the body classes', () => {
    expect(themeKind(['vscode-light'])).toBe('light');
    expect(themeKind(['vscode-high-contrast-light', 'vscode-high-contrast'])).toBe('light');
    expect(themeKind(['vscode-dark'])).toBe('dark');
    expect(themeKind(['vscode-high-contrast'])).toBe('dark');
  });
});
