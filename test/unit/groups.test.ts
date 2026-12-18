import { describe, expect, it } from 'vitest';
import { collapseRegions, expandRegions, wholeGraph } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import {
  closeGroup,
  groupOps,
  hideGroup,
  openGroup,
  pinGroup,
  renameGroup,
  ungroup,
} from '../../src/core/nav/groupActions';
import { defaultGroupName, groupName } from '../../src/core/nav/groupName';
import {
  canGroup,
  groupableOps,
  groupBlocker,
  opsBetween,
  opsTakenBy,
  parentGroup,
} from '../../src/core/nav/groupRules';
import { groupKey } from '../../src/core/nav/groups';
import { History } from '../../src/core/nav/history';
import { initialState, type NavState, sameState } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { opKey } from '../../src/core/ssa/graphCache';
import type { Op } from '../../src/core/ssa/structure';
import { fixtureBytes } from './fixture';

const TEXT = new TextDecoder().decode(fixtureBytes('nav/loop.mlir'));
const graph = buildGraph(TEXT);

function op(name: string, on: SsaGraph = graph): Op {
  return on.structure.ops.find((o) =>
    on.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
  )!;
}
const node = (o: Op): Node => ({ kind: 'op', op: o });

/** The whole graph with the regions of `%r` open. */
function opened(on: SsaGraph = graph): NavState {
  return expandRegions(on, wholeGraph(on, initialState(on, undefined)), 'all');
}

const start = opened();
const update = [op('%next'), op('%s')];

describe('group actions', () => {
  it('groups closed with the default name, then renames, opens, closes and ungroups', () => {
    const grouped = groupOps(graph, start, update);
    const [key, group] = [...grouped.groups][0]!;
    expect(grouped.groups.size).toBe(1);
    expect(group!.open).toBe(false);
    expect(groupName(graph, group!)).toBe('%s = arith.addf');
    expect(group!.ops).toEqual(update);

    const renamed = renameGroup(grouped, key!, 'update');
    expect(groupName(graph, renamed.groups.get(key!)!)).toBe('update');
    const unnamed = renameGroup(renamed, key!, '  ');
    expect(groupName(graph, unnamed.groups.get(key!)!)).toBe('%s = arith.addf');

    const open = openGroup(unnamed, key!);
    expect(open.groups.get(key!)!.open).toBe(true);
    const closed = closeGroup(open, key!);
    expect(closed.groups.get(key!)!.open).toBe(false);
    expect(ungroup(closed, key!).groups.size).toBe(0);
  });

  it('names a group from the typed name, trimmed, or the default for spaces', () => {
    const named = groupOps(graph, start, update, '  update ');
    expect([...named.groups.values()][0]!.name).toBe('update');
    const blank = groupOps(graph, start, update, '   ');
    expect([...blank.groups.values()][0]!.name).toBeUndefined();
    expect(defaultGroupName(graph, { ops: update })).toBe('%s = arith.addf');
  });

  it('leaves the focus and what is shown alone, and changes nothing when nothing changes', () => {
    const grouped = groupOps(graph, start, update, 'update');
    expect(grouped.focus).toBe(start.focus);
    expect(grouped.opened).toBe(start.opened);
    const key = groupKey(update);
    expect(openGroup(closeGroup(grouped, key), key)).not.toBe(grouped);
    expect(closeGroup(grouped, key)).toBe(grouped);
    expect(renameGroup(grouped, key, 'update')).toBe(grouped);
    expect(ungroup(grouped, 'group:none')).toBe(grouped);
    expect(openGroup(grouped, 'group:none')).toBe(grouped);
  });

  it('is taken back one step at a time by undo', () => {
    const history = new History<NavState>();
    const steps: NavState[] = [start];
    const apply = (f: (s: NavState) => NavState): void => {
      const before = steps[steps.length - 1]!;
      const after = f(before);
      expect(sameState(before, after)).toBe(false);
      history.record(before, undefined);
      steps.push(after);
    };
    const key = groupKey(update);
    apply((s) => groupOps(graph, s, update));
    apply((s) => renameGroup(s, key, 'update'));
    apply((s) => renameGroup(s, key, undefined));
    apply((s) => openGroup(s, key));
    apply((s) => closeGroup(s, key));
    apply((s) => ungroup(s, key));
    let current = steps[steps.length - 1]!;
    for (let i = steps.length - 2; i >= 0; i--) {
      current = history.undo(current, undefined)!.state;
      expect(sameState(current, steps[i]!)).toBe(true);
    }
    expect(history.canUndo).toBe(false);
  });

  it('hides and pins all the ops of a group', () => {
    const grouped = groupOps(graph, start, update);
    const key = groupKey(update);
    const hidden = hideGroup(graph, grouped, key);
    for (const o of update) expect(hidden.hidden.has(nodeKey(node(o)))).toBe(true);
    const pinned = pinGroup(graph, grouped, key);
    for (const o of update) expect(pinned.pinned.has(nodeKey(node(o)))).toBe(true);
  });

  it('is left alone by the sub-region actions', () => {
    const grouped = groupOps(graph, start, update);
    const [loop] = graph.structure.ops.filter((o) => o.name === 'scf.for');
    const collapsed = collapseRegions(graph, grouped, 'all', node(loop!));
    expect(collapsed.groups).toBe(grouped.groups);
    expect(expandRegions(graph, collapsed, 'all', node(loop!)).groups).toBe(grouped.groups);
  });
});

describe('group rules', () => {
  it('ignores block arguments and counts only ops', () => {
    const argument: Node = {
      kind: 'argument',
      value: graph.values.find((v) => v.name === '%acc')!,
    };
    expect(groupableOps([argument, node(op('%s')), node(op('%next')), node(op('%s'))])).toEqual(
      update,
    );
    expect(canGroup(graph, start, [argument, node(op('%s'))])).toBe(false);
    expect(canGroup(graph, start, [argument, ...update.map(node)])).toBe(true);
  });

  it('allows only ops directly in the same region', () => {
    expect(groupBlocker(graph, start.groups, [op('%next')])).toBe('few');
    expect(groupBlocker(graph, start.groups, [op('%p'), op('%next')])).toBe('regions');
    expect(groupBlocker(graph, start.groups, [op('%next'), op('%out')])).toBe('regions');
    expect(groupBlocker(graph, start.groups, [op('%p'), op('%q')])).toBeUndefined();
  });

  it('takes the body of a region op along', () => {
    const grouped = groupOps(graph, start, [op('%in'), op('%next')]);
    const [group] = grouped.groups.values();
    expect(opsTakenBy(graph, group!).map((o) => o.name)).toEqual([
      'scf.for',
      'arith.mulf',
      'arith.addf',
      'scf.yield',
      'arith.addf',
    ]);
  });

  it('allows a group wholly inside another, never a partial overlap', () => {
    const inner = groupOps(graph, start, update);
    const outer = groupOps(graph, inner, [op('%next'), op('%s'), op('%in')]);
    expect(outer.groups.size).toBe(2);
    expect(parentGroup(graph, outer, [...outer.groups.values()][0]!)).toBe(
      groupKey([op('%in'), op('%next'), op('%s')]),
    );
    expect(parentGroup(graph, outer, [...outer.groups.values()][1]!)).toBeUndefined();

    expect(groupBlocker(graph, inner.groups, [op('%s'), op('%in')])).toBe('overlap');
    expect(groupOps(graph, inner, [op('%s'), op('%in')])).toBe(inner);
    // The same ops again would add nothing.
    expect(groupBlocker(graph, inner.groups, update)).toBe('overlap');
    // A group of a region op holds the groups of its body.
    const body = groupOps(graph, start, [op('%p'), op('%q')]);
    expect(groupBlocker(graph, body.groups, [op('%in'), op('%next')])).toBeUndefined();
    expect(groupBlocker(graph, body.groups, [op('%m'), op('%in')])).toBeUndefined();
  });

  it('reports the inner loop as lying between %m and %next', () => {
    expect(opsBetween(graph, [op('%m'), op('%next')])).toEqual([op('%in')]);
    expect(opsBetween(graph, update)).toEqual([]);
    expect(opsBetween(graph, [op('%m'), op('%in')])).toEqual([]);
    // Grouping them with it leaves nothing more between.
    expect(opsBetween(graph, [op('%m'), op('%in'), op('%next')])).toEqual([]);
  });

  it('does not count what a loop carries to its next iteration', () => {
    // %next is yielded back to %acc, which %m reads: no way back from %next to %m.
    expect(opsBetween(graph, [op('%next'), op('%m')])).toEqual([op('%in')]);
    expect(opsBetween(graph, [op('%m'), op('%s')])).toEqual([op('%in'), op('%next')]);
    expect(opsBetween(graph, [op('%zero'), op('%out')])).toEqual([op('%r')]);
  });

  it('knows nothing of different regions', () => {
    expect(opsBetween(graph, [op('%p'), op('%next')])).toEqual([]);
  });
});

describe('saving groups', () => {
  it('survives save and load, with name and openness', () => {
    const grouped = openGroup(
      groupOps(graph, groupOps(graph, start, update, 'update'), [op('%p'), op('%q')]),
      groupKey([op('%p'), op('%q')]),
    );
    const loaded = loadState(graph, JSON.parse(JSON.stringify(saveState(graph, grouped))));
    expect(loaded && sameState(loaded, grouped)).toBe(true);
    expect([...loaded!.groups.values()].map((g) => [g.name, g.open])).toEqual([
      ['update', false],
      [undefined, true],
    ]);
  });

  it('leaves groups out of states with none', () => {
    expect('groups' in saveState(graph, start)).toBe(false);
    expect(loadState(graph, saveState(graph, start))?.groups.size).toBe(0);
  });

  it('drops saved groups that no longer resolve or break the rules', () => {
    const saved = JSON.parse(JSON.stringify(saveState(graph, start)));
    saved.groups = [
      { ops: ['nope', 'nada'] },
      'junk',
      { ops: [] },
      { ops: 5 },
      { ops: [opKey(graph, op('%next')), opKey(graph, op('%p'))] },
    ];
    expect(loadState(graph, saved)?.groups.size).toBe(0);
  });
});

describe('groups in another pass', () => {
  const changed = (replace: (text: string) => string): SsaGraph => buildGraph(replace(TEXT));

  it('keeps the ops that match, with name and openness', () => {
    const grouped = openGroup(
      groupOps(graph, start, [op('%next'), op('%s'), op('%in')], 'update'),
      groupKey([op('%in'), op('%next'), op('%s')]),
    );
    const to = changed((t) =>
      t
        .replace('%q = arith.addf %p, %sum', '%q2 = arith.addf %p, %sum')
        .replace('%q : f32', '%q2 : f32'),
    );
    const moved = rebaseState(graph, to, grouped)!;
    const [group] = moved.groups.values();
    expect(group!.ops.map((o) => to.info[o.id]!.results[0]?.name)).toEqual(['%in', '%next', '%s']);
    expect(group!.name).toBe('update');
    expect(group!.open).toBe(true);
    expect(moved.groups.has(groupKey(group!.ops))).toBe(true);
  });

  it('keeps one with two ops left and drops it with fewer', () => {
    const grouped = groupOps(graph, start, [op('%next'), op('%s'), op('%in')]);
    const two = changed((t) =>
      t.replace(/\s*%in = scf.for[\s\S]*?scf.yield %q : f32\n\s*\}\n/, '\n'),
    );
    expect(
      two.structure.ops.some((o) => o.name === 'scf.for' && two.info[o.id]!.results.length === 1),
    ).toBe(false);
    expect(rebaseState(graph, two, grouped)?.groups.size).toBe(1);
    const one = changed((t) =>
      t
        .replace(/\s*%next = arith.addf %in, %x : f32/, '')
        .replace('%s = arith.addf %sum, %next', '%s = arith.addf %sum, %x')
        .replace('%next, %s', '%x, %s'),
    );
    expect(rebaseState(graph, one, groupOps(graph, start, update))?.groups.size).toBe(0);
  });
});

describe('ops between, through nested regions', () => {
  const captured = buildGraph(new TextDecoder().decode(fixtureBytes('nav/captured.mlir')));
  const c = (name: string): Op => op(name, captured);

  it('counts a result read only inside the body of a region op', () => {
    // %b reaches %d only through %loop, which captures it.
    expect(opsBetween(captured, [c('%a'), c('%d')])).toEqual([c('%b'), c('%loop')]);
  });

  it('counts the values the body of a chosen region op captures', () => {
    // %outer captures %e, which depends on nothing chosen; %a is used after it.
    expect(opsBetween(captured, [c('%e'), c('%g')])).toEqual([c('%outer')]);
    // %loop captures %b, which depends on the chosen %a.
    expect(opsBetween(captured, [c('%a'), c('%loop')])).toEqual([c('%b')]);
  });
});
