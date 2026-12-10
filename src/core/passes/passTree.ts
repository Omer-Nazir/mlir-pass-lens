import { type Scope, scopeLabel } from '../dump/header';
import type { PassEntry } from './passEntries';

export type GroupingMode = 'flat' | 'scope';

export interface EntryNode {
  kind: 'entry';
  entry: PassEntry;
  /** Shown only because unchanged passes are shown: render dimmed. */
  dimmed: boolean;
}

export interface GroupNode {
  kind: 'group';
  /** Stable across rebuilds, for keeping expansion state. */
  id: string;
  label: string;
  children: PassNode[];
  /** Passes in this group and nested groups, containers excluded. */
  passCount: number;
  /** Unchanged passes and containers hidden in this group and nested groups. */
  hiddenCount: number;
}

export type PassNode = EntryNode | GroupNode;

export interface PassTreeOptions {
  mode: GroupingMode;
  showUnchanged: boolean;
}

export interface PassTree {
  nodes: PassNode[];
  /** Unchanged passes and containers hidden in the whole list. */
  hiddenCount: number;
}

export function isHideable(entry: PassEntry): boolean {
  return entry.unchanged || entry.isContainer;
}

export function buildPassTree(entries: readonly PassEntry[], options: PassTreeOptions): PassTree {
  const nodes = options.mode === 'flat' ? flat(entries, options) : byScope(entries, options);
  const hiddenCount = options.showUnchanged ? 0 : entries.filter(isHideable).length;
  return { nodes, hiddenCount };
}

function flat(entries: readonly PassEntry[], options: PassTreeOptions): PassNode[] {
  return entries.flatMap((entry) => entryNode(entry, options));
}

function entryNode(entry: PassEntry, options: PassTreeOptions): EntryNode[] {
  const hideable = isHideable(entry);
  if (hideable && !options.showUnchanged) return [];
  return [{ kind: 'entry', entry, dimmed: hideable }];
}

const TOP_LEVEL = 'top level';

/**
 * One group per scope, nested the way the scopes nest. Inside a group,
 * entries and sub-groups are interleaved in execution order, a sub-group
 * placed where its first pass ran.
 */
function byScope(entries: readonly PassEntry[], options: PassTreeOptions): PassNode[] {
  const root: GroupNode = makeGroup('scope:', TOP_LEVEL);
  const groups = new Map<string, GroupNode>();
  const placed = new Set<GroupNode>();

  for (const entry of entries) {
    const path: readonly Scope[] = entry.primary.scopePath;
    // Single files give top-level dumps no scope; they still get a group.
    const segments = path.length > 0 ? path.map(scopeLabel) : [TOP_LEVEL];
    let parent = root;
    let id = 'scope:';
    for (const segment of segments) {
      id += `/${segment}`;
      let group = groups.get(id);
      if (!group) {
        group = makeGroup(id, segment);
        groups.set(id, group);
      }
      if (!placed.has(group)) {
        parent.children.push(group);
        placed.add(group);
      }
      parent = group;
    }
    const hideable = isHideable(entry);
    if (!entry.isContainer) parent.passCount++;
    if (hideable && !options.showUnchanged) parent.hiddenCount++;
    parent.children.push(...entryNode(entry, options));
  }
  for (const group of root.children) if (group.kind === 'group') addNestedCounts(group);
  return pruneEmpty(root.children);
}

function addNestedCounts(group: GroupNode): void {
  for (const child of group.children) {
    if (child.kind !== 'group') continue;
    addNestedCounts(child);
    group.passCount += child.passCount;
    group.hiddenCount += child.hiddenCount;
  }
}

function makeGroup(id: string, label: string): GroupNode {
  return { kind: 'group', id, label, children: [], passCount: 0, hiddenCount: 0 };
}

/** Drops groups with nothing visible inside; their hidden passes still count upward. */
export function pruneEmpty(nodes: PassNode[]): PassNode[] {
  return nodes.filter((node) => {
    if (node.kind === 'entry') return true;
    node.children = pruneEmpty(node.children);
    return node.children.length > 0;
  });
}
