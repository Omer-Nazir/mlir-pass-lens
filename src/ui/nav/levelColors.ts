/** Producer, consumer and loop colours step from vivid at level 1 to dull at this level and beyond. */
export const SHADES = 5;

type Direction = 'producer' | 'consumer' | 'loop';
type ThemeKind = 'dark' | 'light';

/** Producers blue, consumers orange, loop nodes purple; light themes need darker hues to read. */
const HUES: Record<Direction, Record<ThemeKind, string>> = {
  producer: { dark: '#3794ff', light: '#0066bf' },
  consumer: { dark: '#ff8c00', light: '#b35c00' },
  loop: { dark: '#a970ff', light: '#7a3dd1' },
};

/** Alpha of the line background and of the badge, at the first and last shade. */
const BACKGROUND_ALPHA: Record<ThemeKind, [number, number]> = {
  dark: [0x48, 0x0c],
  light: [0x55, 0x12],
};
const FOREGROUND_ALPHA: [number, number] = [0xff, 0x5c];

/** The shade of a level: 1 for direct neighbours of the focus, up to SHADES. */
export function shadeOf(level: number | undefined): number {
  return Math.min(Math.max(level ?? 1, 1), SHADES);
}

/** Steps inside a region fade a little from their whole level, never as far as the next. */
export const SUB_SHADES = 3;

/** The shade of a tint: its level's, and a quarter further for each step into a region, up to three. */
export function tintShade(level: number | undefined, steps: readonly number[] | undefined): number {
  const step = steps?.[0];
  return shadeOf(level) + (step === undefined ? 0 : Math.min(step, SUB_SHADES) / (SUB_SHADES + 1));
}

/** Background and foreground (badge, region bar) of a direction at a shade, as #rrggbbaa. */
export function levelColors(
  direction: Direction,
  shade: number,
  theme: ThemeKind,
): { background: string; foreground: string } {
  const t = (shadeOf(shade) - 1) / (SHADES - 1);
  const alpha = ([from, to]: [number, number]) =>
    Math.round(from + (to - from) * t)
      .toString(16)
      .padStart(2, '0');
  const hue = HUES[direction][theme];
  return {
    background: hue + alpha(BACKGROUND_ALPHA[theme]),
    foreground: hue + alpha(FOREGROUND_ALPHA),
  };
}
