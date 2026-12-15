import { describe, expect, it } from 'vitest';
import { levelColors } from '../../src/ui/nav/levelColors';
import { nodeColors, themeKind } from '../../src/webview/nodeColors';

describe('nodeColors', () => {
  it('colours the selected node as the focus, the nodes it marks as the text view at their level', () => {
    expect(nodeColors({ role: 'selected' }, 'dark')).toEqual({
      background: 'var(--vscode-mlirPassLens-focusBackground)',
      foreground: 'var(--vscode-mlirPassLens-focusForeground)',
    });
    expect(nodeColors({ role: 'producer', level: 1 }, 'dark')).toEqual(
      levelColors('producer', 1, 'dark'),
    );
    expect(nodeColors({ role: 'consumer', level: 3 }, 'light')).toEqual(
      levelColors('consumer', 3, 'light'),
    );
    expect(nodeColors({ role: 'loop', level: 2 }, 'dark')).toEqual(levelColors('loop', 2, 'dark'));
    // A step into an opened region fades a little from its owner's level.
    expect(nodeColors({ role: 'consumer', level: 2, steps: [1] }, 'dark')).toEqual(
      levelColors('consumer', 2.25, 'dark'),
    );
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
