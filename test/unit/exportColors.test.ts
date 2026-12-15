import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { graphHtml } from '../../src/ui/graph/graphHtml';
import { exportColors, THEME_COLORS } from '../../src/webview/exportColors';
import { nodeColors } from '../../src/webview/nodeColors';

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  contributes: { colors: { id: string; defaults: { dark: string; light: string } }[] };
};

describe('exportColors', () => {
  it("keeps the current theme's colours for its own kind and for transparent", () => {
    expect(exportColors('dark', 'dark')).toEqual({ kind: 'dark', colors: {} });
    expect(exportColors('transparent', 'light')).toEqual({ kind: 'light', colors: {} });
    expect(exportColors('transparent', 'dark')).toEqual({ kind: 'dark', colors: {} });
  });

  it('sets the colours of the other kind', () => {
    expect(exportColors('light', 'dark')).toEqual({ kind: 'light', colors: THEME_COLORS.light });
    expect(exportColors('dark', 'light')).toEqual({ kind: 'dark', colors: THEME_COLORS.dark });
  });

  it("has every theme colour a drawn graph uses, the extension's own at their defaults", () => {
    const page = graphHtml({ cspSource: '', nonce: '', scriptUri: '', view: '' });
    const rules = page.split('\n').filter((line) => line.startsWith('#graph '));
    const drawn = [...rules, JSON.stringify(nodeColors({ role: 'selected' }, 'dark'))].join('\n');
    const used = new Set(
      [...drawn.matchAll(/var\((--vscode-[\w-]+)/g)]
        .map((m) => m[1]!)
        .filter((name) => !name.includes('font')),
    );
    for (const kind of ['light', 'dark'] as const) {
      expect(Object.keys(THEME_COLORS[kind]).sort()).toEqual([...used].sort());
      for (const { id, defaults } of manifest.contributes.colors) {
        const color = THEME_COLORS[kind][`--vscode-${id.replace('.', '-')}`];
        if (color !== undefined) expect(color, id).toBe(defaults[kind]);
      }
    }
  });
});
