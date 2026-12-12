import { describe, expect, it } from 'vitest';
import { levelColors } from '../../src/ui/nav/levelColors';
import { nodeColors, themeKind } from '../../src/webview/nodeColors';

describe('nodeColors', () => {
  it('colours the selected node as the focus, its neighbours as the nearest level', () => {
    expect(nodeColors('selected', 'dark')).toEqual({
      background: 'var(--vscode-mlirPassLens-focusBackground)',
      foreground: 'var(--vscode-mlirPassLens-focusForeground)',
    });
    expect(nodeColors('producer', 'dark')).toEqual(levelColors('producer', 1, 'dark'));
    expect(nodeColors('consumer', 'light')).toEqual(levelColors('consumer', 1, 'light'));
  });

  it('leaves every other node in editor colours', () => {
    expect(nodeColors(undefined, 'dark').background).toBe('var(--vscode-editor-background)');
  });

  it('reads the theme kind from the body classes', () => {
    expect(themeKind(['vscode-light'])).toBe('light');
    expect(themeKind(['vscode-high-contrast-light', 'vscode-high-contrast'])).toBe('light');
    expect(themeKind(['vscode-dark'])).toBe('dark');
    expect(themeKind(['vscode-high-contrast'])).toBe('dark');
  });
});
