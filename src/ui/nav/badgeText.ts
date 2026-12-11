import type { Role } from '../../core/nav/dataflow';
import type { Badge, ChainTint } from '../../core/nav/lineStyles';

// No VS Code API here: the graph webview draws the same badges.

const BADGES: Record<Role, string> = { focus: '◆', producer: '▲', consumer: '▼', related: '◇' };
/** A producer or consumer badge whose way is expanded is hollow. */
const EXPANDED_BADGES: Partial<Record<Role, string>> = { producer: '△', consumer: '▽' };
/** The top of a chain (no producers at all) and its bottom (no consumers). */
const CHAIN_END_BADGES: Partial<Record<Role, string>> = { producer: '⊤', consumer: '⊥' };

export function hasLevel(role: Role): role is 'producer' | 'consumer' {
  return role === 'producer' || role === 'consumer';
}

/** `▲2` for a producer two steps from the focus; the focus and related ops have no level. */
export function badgeText(tint: ChainTint & Partial<Badge>): string {
  const glyph =
    (tint.chainEnd && CHAIN_END_BADGES[tint.role]) ||
    (tint.expanded && EXPANDED_BADGES[tint.role]) ||
    BADGES[tint.role];
  return glyph + (hasLevel(tint.role) && tint.level !== undefined ? tint.level : '');
}
