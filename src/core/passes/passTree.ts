import { isTopLevelModuleScope, type Scope, scopeLabel } from '../dump/header';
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
  /** Filter terms; entries that don't match are left out entirely. */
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
function countEntries(
  group: GroupNode,
  entries: readonly PassEntry[],
  options: PassTreeOptions,
): void {
  for (const entry of entries) {
    if (!entry.isContainer) group.passCount++;
    if (isHidden(entry, options)) group.hiddenCount++;
  }
}

const PHASE_MODES: readonly GroupingMode[] = ['phase', 'phase-scope'];

/** Modes offered for a source: the phase modes need a phase profile. */
export function availableModes(hasPhases: boolean): GroupingMode[] {
  return hasPhases ? ['flat', 'scope', ...PHASE_MODES] : ['flat', 'scope'];
}

/** `auto` is phase-then-scope when a profile applies, else scope; unavailable modes fall back to flat. */
export function resolveMode(requested: GroupingMode | 'auto', hasPhases: boolean): GroupingMode {
  if (requested === 'auto') return hasPhases ? 'phase-scope' : 'scope';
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
    countEntries(group, inGroup, options);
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

interface Placed {
  entry: PassEntry;
  /** Scopes below the top-level op, outermost first; empty for the top-level op. */
  path: readonly Scope[];
}

/**
 * Execution order first, then target. Passes on the op of a level stay in
 * order. Passes on ops nested in it that run between two of its own passes
 * form a run: one group per nested op, in the order the ops first ran,
 * wrapped in a group for the run when there are several. A nested pipeline
 * (pass on the outer op, then the inner passes, then the outer op again) reads
 * as it ran. Hidden passes don't split a run.
 */
function byScope(
  entries: readonly PassEntry[],
  options: PassTreeOptions,
  idPrefix: string,
): PassNode[] {
  const placed = entries.map((entry) => ({ entry, path: belowTop(entry.primary.scopePath) }));
  return pruneEmpty(levelNodes(placed, 0, idPrefix, options));
}

/** Single files give the top-level op no scope or a symbol-less module; tree folders start at it. */
function belowTop(path: readonly Scope[]): readonly Scope[] {
  return isTopLevelModuleScope(path[0]) ? path.slice(1) : path;
}

function levelNodes(
  items: readonly Placed[],
  depth: number,
  idPrefix: string,
  options: PassTreeOptions,
): PassNode[] {
  const nodes: PassNode[] = [];
  let run: Placed[] = [];
  let runCount = 0;
  const flush = (): void => {
    if (run.length === 0) return;
    nodes.push(...runNodes(run, depth, `${idPrefix}/run${runCount++}`, options));
    run = [];
  };
  for (const item of items) {
    if (item.path.length > depth) {
      run.push(item);
    } else if (!isHidden(item.entry, options)) {
      flush();
      nodes.push(...entryNode(item.entry, options));
    }
  }
  flush();
  return nodes;
}

/** The run's op groups, wrapped when more than one has something visible. */
function runNodes(
  run: readonly Placed[],
  depth: number,
  id: string,
  options: PassTreeOptions,
): PassNode[] {
  const byOp = new Map<string, { scope: Scope; items: Placed[] }>();
  for (const item of run) {
    const scope = item.path[depth]!;
    const key = scopeLabel(scope);
    const op = byOp.get(key);
    if (op) op.items.push(item);
    else byOp.set(key, { scope, items: [item] });
  }
  const visible: { scope: Scope; group: GroupNode }[] = [];
  for (const [label, { scope, items }] of byOp) {
    const group = makeGroup(`${id}/${label}`, label);
    countEntries(
      group,
      items.map((i) => i.entry),
      options,
    );
    group.children = pruneEmpty(levelNodes(items, depth + 1, group.id, options));
    if (group.children.length > 0) visible.push({ scope, group });
  }
  if (visible.length <= 1) return visible.map((v) => v.group);
  const wrapper = makeGroup(id, runLabel(visible.map((v) => v.scope)));
  countEntries(
    wrapper,
    run.map((i) => i.entry),
    options,
  );
  wrapper.children = visible.map((v) => v.group);
  return [wrapper];
}

/** `func.func ×12`, or one such part per op kind in the order they first ran. */
function runLabel(scopes: readonly Scope[]): string {
  const counts = new Map<string, number>();
  for (const scope of scopes) counts.set(scope.opName, (counts.get(scope.opName) ?? 0) + 1);
  return [...counts].map(([opName, n]) => `${opName} ×${n}`).join(', ');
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
