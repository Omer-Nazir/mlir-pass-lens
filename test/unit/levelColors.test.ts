import { describe, expect, it } from 'vitest';
import { badgeText, chainEndBar } from '../../src/ui/nav/badgeText';
import { levelColors, SHADES, shadeOf, tintShade } from '../../src/ui/nav/levelColors';

const alpha = (color: string) => parseInt(color.slice(7), 16);

describe('levelColors', () => {
  it('keeps producers blue, consumers orange and loop nodes purple at every level', () => {
    for (let shade = 1; shade <= SHADES; shade++) {
      expect(levelColors('producer', shade, 'dark').background.slice(0, 7)).toBe('#3794ff');
      expect(levelColors('consumer', shade, 'dark').foreground.slice(0, 7)).toBe('#ff8c00');
      expect(levelColors('loop', shade, 'dark').foreground.slice(0, 7)).toBe('#a970ff');
    }
  });

  it('dulls with each level, background and badge alike', () => {
    for (const theme of ['dark', 'light'] as const) {
      for (let shade = 2; shade <= SHADES; shade++) {
        const before = levelColors('producer', shade - 1, theme);
        const now = levelColors('producer', shade, theme);
        expect(alpha(now.background)).toBeLessThan(alpha(before.background));
        expect(alpha(now.foreground)).toBeLessThan(alpha(before.foreground));
      }
    }
    expect(alpha(levelColors('consumer', 1, 'dark').foreground)).toBe(0xff);
  });

  it('gives deep levels the dullest shade and a missing level the first', () => {
    expect(shadeOf(40)).toBe(SHADES);
    expect(shadeOf(undefined)).toBe(1);
    expect(levelColors('consumer', 40, 'light')).toEqual(levelColors('consumer', SHADES, 'light'));
  });

  it('fades steps into a region a little, never as far as the next level', () => {
    expect(tintShade(1, undefined)).toBe(1);
    expect(tintShade(1, [1])).toBeGreaterThan(1);
    expect(tintShade(1, [2])).toBeGreaterThan(tintShade(1, [1]));
    expect(tintShade(1, [9, 4])).toBe(tintShade(1, [3]));
    expect(tintShade(1, [9])).toBeLessThan(2);
  });
});

describe('badgeText', () => {
  it('reads a level with its steps into regions, and leaves an unmarked node blank', () => {
    expect(badgeText({ role: 'consumer', level: 1, steps: [2, 1], chainEnd: false })).toBe(
      '▼1.2.1',
    );
    expect(badgeText({ role: 'producer', level: 2, chainEnd: false })).toBe('▲2');
    expect(badgeText({ role: 'plain', level: undefined, chainEnd: false })).toBe('');
  });

  it('is hollow at the end of a chain, with a bar across the tip', () => {
    const producer = { role: 'producer', level: 2, chainEnd: true } as const;
    const consumer = { role: 'consumer', level: 1, chainEnd: true } as const;
    expect(badgeText(producer)).toBe('△2');
    expect(badgeText(consumer)).toBe('▽1');
    expect(chainEndBar(producer)).toContain('calc(50% - '); // above
    expect(chainEndBar(consumer)).toContain('calc(50% + '); // below
  });

  it('has no bar on an expanded badge, which is hollow too', () => {
    const expanded = { role: 'producer', level: 2, chainEnd: false, expanded: true } as const;
    expect(badgeText(expanded)).toBe('△2');
    expect(chainEndBar(expanded)).toBeUndefined();
  });
});
