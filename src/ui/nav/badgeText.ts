import type { Badge, ChainTint } from '../../core/nav/lineStyles';
import type { TintRole } from '../../core/nav/nodeTint';

// No VS Code API here: the graph webview draws the same badges.

/** A node off the data's path through an opened region has no badge. */
const BADGES: Record<TintRole, string> = {
  focus: '◆',
  producer: '▲',
  consumer: '▼',
  related: '◇',
  plain: '',
};
/** A producer or consumer badge whose way is expanded is hollow. */
const EXPANDED_BADGES: Partial<Record<TintRole, string>> = { producer: '△', consumer: '▽' };
/** The top of a chain (no producers at all) and its bottom (no consumers). */
const CHAIN_END_BADGES: Partial<Record<TintRole, string>> = { producer: '⊤', consumer: '⊥' };

export function hasLevel(role: TintRole): role is 'producer' | 'consumer' {
  return role === 'producer' || role === 'consumer';
}

/**
 * `▲2` for a producer two steps from the focus, `▼1.2` two steps into an
 * opened region at consumer level 1; the focus and related ops have no level.
 */
export function badgeText(tint: ChainTint & Partial<Badge>): string {
  const glyph =
    (tint.chainEnd && CHAIN_END_BADGES[tint.role]) ||
    (tint.expanded && EXPANDED_BADGES[tint.role]) ||
    BADGES[tint.role];
  if (!hasLevel(tint.role) || tint.level === undefined) return glyph;
  return glyph + [tint.level, ...(tint.steps ?? [])].join('.');
}
