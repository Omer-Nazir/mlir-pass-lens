import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { parseToWebview } from '../../src/core/graph/graphMessages';
import { layoutGraph } from '../../src/webview/layout';
import {
  closeRegion,
  collapseRegions,
  expandRegions,
  focusHere,
  focusOfTarget,
  hideNode,
  wholeGraph,
} from '../../src/core/nav/actions';
import { graphModel, type GraphModel } from '../../src/core/graph/graphModel';
import { closedGroupOf } from '../../src/core/graph/groupShape';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { groupOps, openGroup } from '../../src/core/nav/groupActions';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import type { Op } from '../../src/core/ssa/structure';
import { fixtureBytes } from './fixture';

const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));

function op(name: string, on: SsaGraph = graph): Op {
  return on.structure.ops.find((o) =>
    on.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
  )!;
}
const node = (o: Op): Node => ({ kind: 'op', op: o });
const id = (name: string): string => nodeKey(node(op(name)));
const target = (o: Op) => ({ node: node(o), value: undefined, operand: undefined });

/** The whole graph with the regions of `%r` open. */
const start: NavState = expandRegions(
  graph,
  wholeGraph(graph, initialState(graph, undefined)),
  'all',
);
const update = [op('%next'), op('%s')];
const grouped = groupOps(graph, start, update, 'update');
const key = [...grouped.groups.keys()][0]!;

const edgesOf = (model: GraphModel): string[] =>
  model.edges.map((e) => `${e.source}>${e.target}:${e.value}`);

describe('graph model of a closed group', () => {
  const model = graphModel(graph, grouped);
  const group = model.nodes.find((n) => n.id === key)!;

  it('is one node with its name, op count and ops, in place of its ops', () => {
    expect(group.kind).toBe('group');
    expect(group.label).toBe('update');
    expect(group.group).toEqual({
      key,
      name: 'update',
      count: 2,
      ops: ['%next = arith.addf', '%s = arith.addf'],
      open: false,
    });
    const ids = model.nodes.map((n) => n.id);
    expect(ids).not.toContain(id('%next'));
    expect(ids).not.toContain(id('%s'));
    expect(model.nodes.length).toBe(graphModel(graph, start).nodes.length - 1);
  });

  it('leads values into and out of the group, one line each, and drops lines inside it', () => {
    const edges = edgesOf(model);
    for (const into of ['%in', '%x', '%sum'])
      expect(edges.some((e) => e.endsWith(`:${into}`) && e.includes(`>${key}:`))).toBe(true);
    expect(edges).toContain(`${id('%in')}>${key}:%in`);
    const yieldId = model.nodes.find((n) => n.label === 'scf.yield' && n.box === id('%r'))!.id;
    expect(edges).toContain(`${key}>${yieldId}:%next`);
    expect(edges).toContain(`${key}>${yieldId}:%s`);
    expect(edges.filter((e) => e.startsWith(`${key}>${key}`))).toEqual([]);
    expect(model.edges.some((e) => e.source === id('%next') || e.target === id('%s'))).toBe(false);
    expect(new Set(edges).size).toBe(edges.length);
  });

  it('sits in the box of its region, in source order', () => {
    expect(group.box).toBe(id('%r'));
    expect(group.line).toBe(op('%next').startLine);
  });
});

describe('graph model of an open group', () => {
  const open = openGroup(grouped, key);
  const model = graphModel(graph, open);

  it('puts its ops back inside a box with its name', () => {
    expect(model.nodes.map((n) => n.id)).toContain(id('%next'));
    const box = model.boxes.find((b) => b.id === key)!;
    expect(box.label).toBe('update');
    expect(box.group?.open).toBe(true);
    expect(box.box).toBe(id('%r'));
    for (const name of ['%next', '%s'])
      expect(model.nodes.find((n) => n.id === id(name))!.box).toBe(key);
    expect(model.nodes.find((n) => n.id === id('%in'))!.box).toBe(id('%r'));
  });

  it('keeps the lines between its ops', () => {
    expect(edgesOf(model)).toContain(`${id('%next')}>${id('%s')}:%next`);
  });
});

describe('nested groups', () => {
  const outer = [op('%m'), op('%in'), op('%next'), op('%s')];
  const nested = openGroup(groupOps(graph, grouped, outer, 'outer'), key);
  const outerKey = [...nested.groups.keys()].find((k) => k !== key)!;
  const closedInner = groupOps(graph, grouped, outer, 'outer');

  it('nests their boxes', () => {
    const model = graphModel(graph, openGroup(nested, outerKey));
    const inner = model.boxes.find((b) => b.id === key)!;
    expect(inner.box).toBe(outerKey);
    expect(model.boxes.find((b) => b.id === outerKey)!.box).toBe(id('%r'));
    expect(model.nodes.find((n) => n.id === id('%next'))!.box).toBe(key);
    expect(model.nodes.find((n) => n.id === id('%m'))!.box).toBe(outerKey);
    // Outer ones first.
    const order = model.boxes.map((b) => b.id);
    expect(order.indexOf(outerKey)).toBeLessThan(order.indexOf(key));
    // An op's own region stays its box.
    expect(model.nodes.find((n) => n.id === id('%p'))!.box).toBe(id('%in'));
    expect(model.nodes.find((n) => n.id === id('%in'))!.box).toBe(outerKey);
  });

  it('puts a closed group inside an open one as a node in its box', () => {
    const model = graphModel(graph, openGroup(closedInner, outerKey));
    const inner = model.nodes.find((n) => n.id === key)!;
    expect(inner.kind).toBe('group');
    expect(inner.box).toBe(outerKey);
  });

  it('swallows the groups in a closed group', () => {
    const model = graphModel(graph, nested);
    expect(model.nodes.map((n) => n.id)).toContain(outerKey);
    expect(model.nodes.map((n) => n.id)).not.toContain(key);
    expect(model.boxes.map((b) => b.id)).not.toContain(key);
    expect(model.nodes.map((n) => n.id)).not.toContain(id('%p'));
    expect(model.boxes.map((b) => b.id)).not.toContain(id('%in'));
  });
});

describe('what a closed group says of its ops', () => {
  it('is the focus when one of its ops is', () => {
    const focused = focusHere(graph, grouped, focusOfTarget(graph, target(op('%next'))));
    const group = graphModel(graph, focused).nodes.find((n) => n.id === key)!;
    expect(group.focus).toBe(true);
    expect(group.tint.role).toBe('focus');
  });

  it('is traced or pinned as its ops are, and coloured for the nearest one else', () => {
    const focused = focusHere(graph, grouped, focusOfTarget(graph, target(op('%m'))));
    const group = graphModel(graph, focused).nodes.find((n) => n.id === key)!;
    expect(group.focus).toBe(false);
    expect(group.tint.role).not.toBe('plain');
    expect(group.pinned).toBe(false);
  });
});

describe('groups with ops not shown', () => {
  it('is absent when none of its ops is shown', () => {
    const closed = closeRegion(graph, grouped, target(op('%r')));
    const model = graphModel(graph, closed);
    expect(model.nodes.some((n) => n.group)).toBe(false);
    expect(model.boxes.some((b) => b.group)).toBe(false);
  });

  it('stands for the shown ones when only some are', () => {
    const model = graphModel(graph, hideNode(graph, grouped, target(op('%s'))));
    const group = model.nodes.find((n) => n.id === key)!;
    expect(group.group?.count).toBe(2);
    expect(edgesOf(model)).toContain(`${id('%in')}>${key}:%in`);
  });
});

describe('reaching an op in a closed group', () => {
  const visible = visibleNodes(graph, grouped);

  it('finds the group, and none for an op outside or in an open group', () => {
    expect(closedGroupOf(graph, grouped, visible, id('%next'))).toBe(key);
    expect(closedGroupOf(graph, grouped, visible, id('%m'))).toBeUndefined();
    const open = openGroup(grouped, key);
    expect(closedGroupOf(graph, open, visibleNodes(graph, open), id('%next'))).toBeUndefined();
  });

  it('does not open the group when a region is collapsed or expanded', () => {
    const kept = collapseRegions(graph, grouped, 'all', node(op('%r')));
    expect(kept.groups.get(key)!.open).toBe(false);
  });
});

describe('a model with groups', () => {
  const states = {
    closed: grouped,
    open: openGroup(grouped, key),
  };

  it.each(Object.entries(states))('survives the webview message, %s', (_, state) => {
    const model = graphModel(graph, state);
    const json: unknown = JSON.parse(
      JSON.stringify({ type: 'show', model, selection: { id: key, direct: false } }),
    );
    expect(parseToWebview(json)?.type).toBe('show');
  });

  it.each(Object.entries(states))('lays out, %s', async (_, state) => {
    const model = graphModel(graph, state);
    const layout = await layoutGraph(model, () => ({ width: 120, height: 24 }), new ELK());
    expect(layout.boxes.has(key)).toBe(true);
  });
});
