import { type Scope, scopeLabel } from '../dump/header';
import { type PhaseAssignment, START_PHASE } from '../phases/assignPhases';
import type { PassEntry } from './passEntries';
import { matchesFilter } from './passFilter';

export type GroupingMode = 'flat' | 'scope' | 'phase' | 'phase-scope';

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
  mode: GroupingMode | 'auto';
  showUnchanged: boolean;
  /** Needed by the phase modes; without it they fall back to flat. */
  phases?: PhaseAssignment;
  /** Filter terms (SPEC §3.4); entries that don't match are left out entirely. */
  filter?: readonly string[];
}

export interface PassTree {
  nodes: PassNode[];
  /** Unchanged passes and containers hidden in the whole list. */
  hiddenCount: number;
}

function isHideable(entry: PassEntry): boolean {
  return entry.unchanged || entry.isContainer;
}

function isHidden(entry: PassEntry, options: PassTreeOptions): boolean {
  return !options.showUnchanged && isHideable(entry);
}

/** Containers don't count as changes; hidden passes are counted, not listed. */
function countEntry(group: GroupNode, entry: PassEntry, options: PassTreeOptions): void {
  if (!entry.isContainer) group.passCount++;
  if (isHidden(entry, options)) group.hiddenCount++;
}

const PHASE_MODES: readonly GroupingMode[] = ['phase', 'phase-scope'];

/** Modes offered for a source: the phase modes need a phase profile. */
export function availableModes(hasPhases: boolean): GroupingMode[] {
  return hasPhases ? ['flat', 'scope', ...PHASE_MODES] : ['flat', 'scope'];
}

/** `auto` is phase-then-scope when a profile applies, else flat; unavailable modes fall back to flat. */
export function resolveMode(requested: GroupingMode | 'auto', hasPhases: boolean): GroupingMode {
  if (requested === 'auto') return hasPhases ? 'phase-scope' : 'flat';
  return availableModes(hasPhases).includes(requested) ? requested : 'flat';
}

export function buildPassTree(all: readonly PassEntry[], options: PassTreeOptions): PassTree {
  const terms = options.filter ?? [];
  const entries = terms.length > 0 ? all.filter((e) => matchesFilter(e, terms)) : all;
  const nodes = build(entries, options);
  const hiddenCount = entries.filter((e) => isHidden(e, options)).length;
  return { nodes, hiddenCount };
}

function build(entries: readonly PassEntry[], options: PassTreeOptions): PassNode[] {
  const { phases } = options;
  const mode = resolveMode(options.mode, phases !== undefined);
  const resolved = { ...options, mode };
  if (mode === 'scope') return byScope(entries, resolved, 'scope:');
  if (PHASE_MODES.includes(mode) && phases) return byPhase(entries, resolved, phases);
  return flat(entries, resolved);
}

/**
 * One group per (run, phase). Phases only move forward within a run, so
 * groups in execution order are already in pipeline order.
 */
function byPhase(
  entries: readonly PassEntry[],
  options: PassTreeOptions,
  phases: PhaseAssignment,
): PassNode[] {
  const groups: { group: GroupNode; entries: PassEntry[] }[] = [];
  for (const entry of entries) {
    const { run, phase } = phases.byDump[entry.primary.index] ?? { run: 1, phase: START_PHASE };
    const id = `phase:${run}:${phase}`;
    let last = groups[groups.length - 1];
    if (last?.group.id !== id) {
      const label = phases.runCount > 1 ? `Run ${run} › ${phase}` : phase;
      last = { group: makeGroup(id, label), entries: [] };
      groups.push(last);
    }
    last.entries.push(entry);
  }
  for (const { group, entries: inGroup } of groups) {
    for (const entry of inGroup) countEntry(group, entry, options);
    group.children =
      options.mode === 'phase-scope'
        ? byScope(inGroup, options, `${group.id}/scope:`)
        : flat(inGroup, options);
  }
  return pruneEmpty(groups.map((g) => g.group));
}

function flat(entries: readonly PassEntry[], options: PassTreeOptions): PassNode[] {
  return entries.flatMap((entry) => entryNode(entry, options));
}

function entryNode(entry: PassEntry, options: PassTreeOptions): EntryNode[] {
  if (isHidden(entry, options)) return [];
  return [{ kind: 'entry', entry, dimmed: isHideable(entry) }];
}

/** Label for the top-level operation when a dump has no scope. */
export const TOP_LEVEL = 'top level';

/**
 * One group per scope, nested the way the scopes nest. Inside a group,
 * entries and sub-groups are interleaved in execution order, a sub-group
 * placed where its first pass ran.
 */
function byScope(
  entries: readonly PassEntry[],
  options: PassTreeOptions,
  idPrefix: string,
): PassNode[] {
  const root: GroupNode = makeGroup(idPrefix, TOP_LEVEL);
  const groups = new Map<string, GroupNode>();

  for (const entry of entries) {
    const path: readonly Scope[] = entry.primary.scopePath;
    // Single files give top-level dumps no scope; they still get a group.
    const segments = path.length > 0 ? path.map(scopeLabel) : [TOP_LEVEL];
    let parent = root;
    let id = idPrefix;
    for (const segment of segments) {
      id += `/${segment}`;
      let group = groups.get(id);
      if (!group) {
        group = makeGroup(id, segment);
        groups.set(id, group);
        parent.children.push(group);
      }
      parent = group;
    }
    countEntry(parent, entry, options);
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
function pruneEmpty(nodes: PassNode[]): PassNode[] {
  return nodes.filter((node) => {
    if (node.kind === 'entry') return true;
    node.children = pruneEmpty(node.children);
    return node.children.length > 0;
  });
}
