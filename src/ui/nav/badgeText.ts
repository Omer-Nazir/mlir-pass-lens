import type { Badge, ChainTint, LineTint } from '../../core/nav/lineStyles';

type BadgeRole = LineTint['role'];

// No VS Code API here: the graph webview draws the same badges.

/** A node off the data's path through an opened region has no badge. */
const BADGES: Record<BadgeRole, string> = {
  selected: '●',
  focus: '◆',
  producer: '▲',
  consumer: '▼',
  loop: '↻',
  related: '◇',
  plain: '',
};
/** Hollow: its way is expanded, or it is a chain's end, where `chainEndBar` tells it apart. */
const HOLLOW_BADGES: Partial<Record<BadgeRole, string>> = { producer: '△', consumer: '▽' };

/** A loop node's badge has no hollow form: the hover says which ways are expanded. */
export function hasLevel(role: BadgeRole): role is 'producer' | 'consumer' | 'loop' {
  return role === 'producer' || role === 'consumer' || role === 'loop';
}

/**
 * `▲2` for a producer two steps from the focus, `▼1.2` two steps into an
 * opened region at consumer level 1, `↻1` for a node one step from the
 * focus around a loop; the focus, the selected op and its direct producers
 * and consumers, and related ops have no level.
 */
export function badgeText(tint: ChainTint & Partial<Badge>): string {
  const glyph = ((tint.chainEnd || tint.expanded) && HOLLOW_BADGES[tint.role]) || BADGES[tint.role];
  if (!hasLevel(tint.role) || tint.level === undefined) return glyph;
  return glyph + [tint.level, ...(tint.steps ?? [])].join('.');
}

/**
 * The bar across the triangle's tip at the top of a chain (no producers at
 * all) or its bottom (no consumers), as CSS for the badge's element: no
 * character has the shape. One character wide, in the badge's colour.
 */
export function chainEndBar(tint: ChainTint): string | undefined {
  if (!tint.chainEnd || !HOLLOW_BADGES[tint.role]) return undefined;
  // From the line's middle, as the text is, so it keeps its distance from the tip at any line height.
  const y = tint.role === 'producer' ? '- 0.5em' : '+ 0.5em';
  return `background: linear-gradient(currentColor, currentColor) 0 calc(50% ${y}) / 1ch max(1px, 0.09em) no-repeat`;
}
