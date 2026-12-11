import { describe, expect, it } from 'vitest';
import { levelColors, SHADES, shadeOf } from '../../src/ui/nav/levelColors';

const alpha = (color: string) => parseInt(color.slice(7), 16);

describe('levelColors', () => {
  it('keeps producers blue and consumers orange at every level', () => {
    for (let shade = 1; shade <= SHADES; shade++) {
      expect(levelColors('producer', shade, 'dark').background.slice(0, 7)).toBe('#3794ff');
      expect(levelColors('consumer', shade, 'dark').foreground.slice(0, 7)).toBe('#ff8c00');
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
});
