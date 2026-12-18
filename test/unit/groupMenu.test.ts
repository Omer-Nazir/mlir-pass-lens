import { describe, expect, it } from 'vitest';
import { parseFromWebview, parseToWebview } from '../../src/core/graph/graphMessages';
import type { GraphNode } from '../../src/core/graph/graphModel';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandRegions, wholeGraph } from '../../src/core/nav/actions';
import { groupOps, ungroup } from '../../src/core/nav/groupActions';
import { groupName } from '../../src/core/nav/groupName';
import { groupBlocker, opsBetween } from '../../src/core/nav/groupRules';
import { opsOfKeys } from '../../src/core/nav/groupSelection';
import { History } from '../../src/core/nav/history';
import { initialState, type NavState, sameState } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { groupEntries, markedEntries, menuEntries } from '../../src/webview/nodeActions';
import { fixtureBytes } from './fixture';

const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
const start = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');

/** The key of the node that the graph draws with this label start. */
function key(state: NavState, prefix: string): string {
  const node = graphModel(graph, state).nodes.find((n) => n.label.startsWith(prefix));
  if (!node) throw new Error(`no node ${prefix}`);
  return node.id;
}
const update = (state: NavState) => [key(state, '%next'), key(state, '%s =')];

const NODE = graphModel(graph, start).nodes.find((n) => n.kind === 'op')!;
const marked = (...nodes: Partial<GraphNode>[]): GraphNode[] =>
  nodes.map((n, i) => ({ ...NODE, id: `op:${i}`, ...n }));

describe('group menus', () => {
  it('offers Group with the count of marked nodes, region arguments left out', () => {
    const labels = (nodes: GraphNode[], groupable: boolean) =>
      markedEntries(nodes, groupable).map((e) => e.label);
    expect(labels(marked({}, {}, {}), true).at(-1)).toBe('Group 3 Nodes…');
    expect(labels(marked({}, { kind: 'argument' }, {}), true).at(-1)).toBe('Group 2 Nodes…');
    expect(labels(marked({}, {}), false).some((l) => l.startsWith('Group'))).toBe(false);
    const group = markedEntries(marked({}, {}), true).at(-1);
    expect(group).toMatchObject({ message: { type: 'group', ids: ['op:0', 'op:1'] } });
  });

  it('does not offer Group for ops in different regions', () => {
    const outer = key(start, '%out');
    const inner = key(start, '%next');
    const ops = opsOfKeys(graph, start, [outer, inner]);
    expect(ops).toHaveLength(2);
    expect(groupBlocker(graph, start.groups, ops)).toBe('regions');
    expect(groupBlocker(graph, start.groups, opsOfKeys(graph, start, update(start)))).toBe(
      undefined,
    );
  });

  it('counts a closed group as the ops in it and ignores arguments', () => {
    const grouped = groupOps(graph, start, opsOfKeys(graph, start, update(start)));
    const groupKey = key(grouped, '%s = arith.addf');
    expect(grouped.groups.has(groupKey)).toBe(true);
    const ops = opsOfKeys(graph, grouped, [groupKey, key(grouped, '%sum')]);
    expect(ops).toHaveLength(2);
    const arguments_ = graphModel(graph, start).nodes.filter((n) => n.kind === 'argument');
    expect(
      opsOfKeys(
        graph,
        start,
        arguments_.map((n) => n.id),
      ),
    ).toEqual([]);
  });

  it('says which ops lie between before grouping across a loop', () => {
    const ops = opsOfKeys(graph, start, [key(start, '%m'), key(start, '%next')]);
    expect(opsBetween(graph, ops).map((o) => o.id)).toHaveLength(1);
  });

  it('makes a group node menu of rename, ungroup, hide and pin', () => {
    const grouped = groupOps(graph, start, opsOfKeys(graph, start, update(start)), 'update');
    const node = graphModel(graph, grouped).nodes.find((n) => n.kind === 'group')!;
    const entries = menuEntries(node, false);
    expect(entries.map((e) => e.label)).toEqual(['Rename Group…', 'Ungroup', 'Hide', 'Pin']);
    expect(groupEntries(node.id)).toEqual(entries);
    for (const entry of entries) {
      if (entry.kind !== 'action') throw new Error('an action');
      expect(parseFromWebview(entry.message)).toEqual(entry.message);
    }
  });

  it('parses the group messages and drops malformed ones', () => {
    for (const message of [
      { type: 'canGroup', ids: ['op:1'] },
      { type: 'group', ids: ['op:1', 'op:2'] },
      { type: 'groupAct', key: 'group:1,2', action: 'rename' },
    ])
      expect(parseFromWebview(message)).toEqual(message);
    for (const bad of [
      { type: 'group', ids: 'op:1' },
      { type: 'group', ids: [1] },
      { type: 'groupAct', key: 'k', action: 'open' },
      { type: 'groupAct', action: 'ungroup' },
    ])
      expect(parseFromWebview(bad)).toBeUndefined();
    expect(parseToWebview({ type: 'canGroup', ids: ['op:1'], ok: true })).toEqual({
      type: 'canGroup',
      ids: ['op:1'],
      ok: true,
    });
    expect(parseToWebview({ type: 'canGroup', ids: 3, ok: true })).toBeUndefined();
  });

  it('follows the example: group as update, undo, group again with the default name', () => {
    const history = new History<NavState>();
    const keys = update(start);
    const ops = opsOfKeys(graph, start, keys);
    const named = groupOps(graph, start, ops, 'update');
    history.record(start, undefined);
    expect(graphModel(graph, named).nodes.find((n) => n.kind === 'group')?.label).toBe('update');
    const taken = history.undo(named, undefined)!.state;
    expect(sameState(taken, start)).toBe(true);
    expect(taken.groups.size).toBe(0);
    // Enter with only spaces gives the default name.
    const again = groupOps(graph, taken, ops, '   ');
    expect([...again.groups.values()].map((g) => groupName(graph, g))).toEqual(['%s = arith.addf']);
    expect(graphModel(graph, again).nodes.find((n) => n.kind === 'group')?.label).toBe(
      '%s = arith.addf',
    );
  });

  it('leaves the ops in the graph on ungroup and changes no navigation text', () => {
    const grouped = groupOps(graph, start, opsOfKeys(graph, start, update(start)));
    const [groupKey] = [...grouped.groups.keys()];
    const free = ungroup(grouped, groupKey!);
    expect(sameState(free, start)).toBe(true);
    expect(graphModel(graph, free).nodes.some((n) => n.kind === 'group')).toBe(false);
    // The navigation view shows ops, not groups: its lines are the same.
    expect(grouped.groups.size).toBe(1);
    expect(grouped.hidden).toEqual(start.hidden);
    expect(grouped.focus).toEqual(start.focus);
  });
});
