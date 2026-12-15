import { describe, expect, it } from 'vitest';
import { parseGrammar } from '../../src/core/highlight/grammar';
import { highlight } from '../../src/core/highlight/highlight';
import { parseJsonc } from '../../src/core/highlight/jsonc';
import { isStyledText } from '../../src/core/highlight/styledText';
import { customizationRules } from '../../src/core/highlight/tokenColorCustomizations';
import { parseTokenColors, styleOf } from '../../src/core/highlight/tokenColors';
import { parseThemeFile } from '../../src/core/highlight/themeFile';

const rules = parseTokenColors([
  { scope: 'entity', settings: { foreground: '#111111', fontStyle: 'italic' } },
  { scope: 'entity.name', settings: { foreground: '#222222' } },
  { scope: ['entity.name.function', 'support.function'], settings: { fontStyle: 'bold' } },
  { scope: 'string', settings: { foreground: '#333333' } },
  { scope: 'meta.embedded string', settings: { foreground: '#444444' } },
  { scope: 'comment', settings: { foreground: '#555555', fontStyle: 'underline strikethrough' } },
  { scope: 'comment.line', settings: { fontStyle: '' } },
  { scope: 'string', settings: { foreground: '#666666' } },
]);

describe('styleOf', () => {
  it('takes the longest scope prefix, and each setting from the most specific rule with it', () => {
    expect(styleOf(rules, ['source', 'entity.name.function.x'])).toEqual({
      foreground: '#222222',
      bold: true,
    });
    expect(styleOf(rules, ['source', 'entity.other'])).toEqual({
      foreground: '#111111',
      italic: true,
    });
  });

  it('matches only at a dot', () => {
    expect(styleOf(rules, ['source', 'entityx'])).toEqual({});
  });

  it('prefers a path that names the scopes around, and a later rule on a tie', () => {
    expect(styleOf(rules, ['source', 'string.quoted'])).toEqual({ foreground: '#666666' });
    expect(styleOf(rules, ['source', 'meta.embedded.x', 'string.quoted'])).toEqual({
      foreground: '#444444',
    });
  });

  it('lets an inner scope keep what it does not set from the scopes around it', () => {
    expect(styleOf(rules, ['source', 'comment.block', 'variable'])).toEqual({
      foreground: '#555555',
      underline: true,
      strikethrough: true,
    });
  });

  it('clears the font style where a rule sets it empty', () => {
    expect(styleOf(rules, ['source', 'comment.line'])).toEqual({ foreground: '#555555' });
  });
});

describe('parseTokenColors', () => {
  it('skips rules without a scope, without settings, or with colours that are not hex', () => {
    expect(
      parseTokenColors([
        { settings: { foreground: '#111111' } },
        { scope: 'a' },
        { scope: 'b', settings: { foreground: 'red' } },
        { scope: 'c', settings: { foreground: '#12345' } },
        { scope: 'd - e', settings: { foreground: '#123' } },
        'f',
      ]),
    ).toEqual([]);
    expect(parseTokenColors('rules')).toEqual([]);
  });
});

describe('customizationRules', () => {
  const setting = {
    comments: '#010101',
    functions: { foreground: '#020202', fontStyle: 'bold' },
    textMateRules: [{ scope: 'variable.other', settings: { foreground: '#030303' } }],
    '[Dark 2026]': {
      textMateRules: [{ scope: 'variable.other', settings: { foreground: '#040404' } }],
    },
    '[Other]': { comments: '#050505' },
  };

  it('turns the shorthands into the scopes they stand for, then adds the rules', () => {
    const custom = customizationRules(setting, 'Some Theme');
    expect(styleOf(custom, ['comment.line'])).toEqual({ foreground: '#010101' });
    expect(styleOf(custom, ['support.function.x'])).toEqual({ foreground: '#020202', bold: true });
    expect(styleOf(custom, ['variable.other'])).toEqual({ foreground: '#030303' });
  });

  it("adds the active theme's own section last, and no other", () => {
    const custom = customizationRules(setting, 'Dark 2026');
    expect(styleOf(custom, ['variable.other'])).toEqual({ foreground: '#040404' });
    expect(styleOf(custom, ['comment'])).toEqual({ foreground: '#010101' });
  });

  it('reads nothing from a setting that is not an object', () => {
    expect(customizationRules('red', 'x')).toEqual([]);
  });
});

describe('parseJsonc', () => {
  it('allows comments and trailing commas, but not inside strings', () => {
    expect(parseJsonc('{ // c\n "a": "//x", /* b */ "b": [1, 2,], }')).toEqual({
      a: '//x',
      b: [1, 2],
    });
    expect(parseJsonc('{"a": "\\"/*"}')).toEqual({ a: '"/*' });
  });

  it('gives undefined for text that does not parse', () => {
    expect(parseJsonc('{ a: 1 }')).toBeUndefined();
  });
});

describe('parseThemeFile', () => {
  it('reads the included file, a tokenColors file, and the rules', () => {
    expect(
      parseThemeFile(
        '{"include": "./base.json", "tokenColors": [{"scope": "a", "settings": {"foreground": "#abc"}}]}',
      ),
    ).toEqual({ include: './base.json', rules: [{ selectors: [['a']], foreground: '#abc' }] });
    expect(parseThemeFile('{"tokenColors": "./t.tmTheme"}')).toEqual({
      tokenColorsFile: './t.tmTheme',
      rules: [],
    });
    expect(parseThemeFile('[]')).toBeUndefined();
  });
});

describe('highlight', () => {
  const grammar = parseGrammar({
    scopeName: 's',
    patterns: [
      { match: '%\\w+', name: 'variable.v' },
      { match: '\\w+\\.\\w+', name: 'entity.name.function' },
      { match: '//.*$', name: 'comment' },
    ],
  })!;

  it('cuts each line into runs, sharing a style between tokens that look the same', () => {
    const styled = highlight(grammar, rules, '%a = f.g %b\n// c');
    expect(styled.lines).toEqual([
      [{ text: '%a = ' }, { text: 'f.g', style: 0 }, { text: ' %b' }],
      [{ text: '// c', style: 1 }],
    ]);
    expect(styled.styles).toEqual([
      { foreground: '#222222', bold: true },
      { foreground: '#555555', underline: true, strikethrough: true },
    ]);
    expect(isStyledText(styled)).toBe(true);
  });

  it('keeps every character of the text', () => {
    const text = 'x %a.b //\n\n  f.g';
    const styled = highlight(grammar, rules, text);
    expect(styled.lines.map((runs) => runs.map((r) => r.text).join('')).join('\n')).toBe(text);
  });
});

describe('isStyledText', () => {
  it('refuses styles out of range, colours that are not hex, and runs without text', () => {
    const style = { foreground: '#123456' };
    expect(isStyledText({ styles: [style], lines: [[{ text: 'a', style: 1 }]] })).toBe(false);
    expect(isStyledText({ styles: [{ foreground: 'url(x)' }], lines: [] })).toBe(false);
    expect(isStyledText({ styles: [], lines: [[{ style: 0 }]] })).toBe(false);
    expect(
      isStyledText({ styles: [style], lines: [[{ text: 'a', style: 0 }, { text: 'b' }]] }),
    ).toBe(true);
  });
});
