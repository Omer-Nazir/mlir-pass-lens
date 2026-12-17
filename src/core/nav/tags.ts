import { type Node, nodeKey } from './dataflow';
import type { NavState } from './navState';

/** A node's tags: only the user writes them, in the order they were added. */
export interface Tagged {
  node: Node;
  tags: readonly string[];
}

/**
 * Tags as the user typed them: commas separate several. Each is trimmed;
 * empty ones, and any already among them, are dropped.
 */
export function parseTags(text: string): string[] {
  return cleanTags(text.split(','));
}

/** Tags from anywhere (a saved state too): only non-empty strings, each once, trimmed. */
export function cleanTags(items: readonly unknown[]): string[] {
  const tags: string[] = [];
  for (const item of items) {
    const tag = typeof item === 'string' ? item.trim() : '';
    if (tag !== '' && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Add Tag: the node keeps its tags, and gets those of `tags` it doesn't have yet, after them. */
export function addTags(state: NavState, node: Node, tags: readonly string[]): NavState {
  const had = state.tags.get(nodeKey(node))?.tags ?? [];
  return setTags(state, node, [...had, ...tags]);
}

/** Edit Tags: the node's tags become `tags`; with none, it has none. */
export function setTags(state: NavState, node: Node, tags: readonly string[]): NavState {
  const key = nodeKey(node);
  const clean = cleanTags(tags);
  if (sameList(state.tags.get(key)?.tags ?? [], clean)) return state;
  const next = new Map(state.tags);
  if (clean.length === 0) next.delete(key);
  else next.set(key, { node, tags: clean });
  return { ...state, tags: next };
}

/** Whether two states tag the same nodes with the same tags, in the same order. */
export function sameTags(a: NavState['tags'], b: NavState['tags']): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [key, { tags }] of a) {
    const other = b.get(key);
    if (!other || !sameList(tags, other.tags)) return false;
  }
  return true;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, i) => tag === b[i]);
}
