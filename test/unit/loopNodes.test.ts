import { describe, expect, it } from 'vitest';
import { expandProducers, isExpanded, openRegion, toggleLoop } from '../../src/core/nav/actions';
import {
  computeLevels,
  computeRoles,
  directionLevels,
  loopLevels,
  type Node,
  nodeKey,
} from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { nodeTint } from '../../src/core/nav/nodeTint';
import { graphModel } from '../../src/core/graph/graphModel';
import { shownLevels } from '../../src/core/nav/shownLevels';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { badgeText } from '../../src/ui/nav/badgeText';
import { levelColors } from '../../src/ui/nav/levelColors';

const LOOP = [
  'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
  '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
  '    %m = arith.mulf %acc, %x : f32', // 2
  '    %next = arith.addf %m, %x : f32', // 3
  '    scf.yield %next : f32', // 4
  '  }', // 5
  '  return %r : f32', // 6
  '}', // 7
];

const opAt = (graph: SsaGraph, line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});
const argNamed = (graph: SsaGraph, name: string): Node => ({
  kind: 'argument',
  value: graph.values.find((v) => v.name === name)!,
});

describe('loop nodes', () => {
  it('marks what is both a producer and a consumer of the focus as a loop node, at the nearer level', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const focus = opAt(graph, 2); // %m
    const roles = computeRoles(graph, focus);
    const levels = computeLevels(graph, focus);
    const next = opAt(graph, 3);
    const acc = argNamed(graph, '%acc');
    expect(roles.get(nodeKey(next))).toBe('loop');
    expect(roles.get(nodeKey(acc))).toBe('loop');
    // %next uses %m now (consumer 1) and feeds it next time round (producer 2).
    expect(levels.get(nodeKey(next))).toBe(1);
    expect(loopLevels(graph, focus, next)).toEqual({ producer: 2, consumer: 1 });
    expect(loopLevels(graph, focus, acc)).toEqual({ producer: 1, consumer: 2 });
    // Off the loop: only one way, and no loop levels.
    expect(roles.get(nodeKey(argNamed(graph, '%init')))).toBe('producer');
    expect(roles.get(nodeKey(opAt(graph, 4)))).toBe('consumer'); // scf.yield
    expect(loopLevels(graph, focus, opAt(graph, 4))).toBeUndefined();
    expect(loopLevels(graph, focus, focus)).toBeUndefined();
  });

  it('gives the graph both levels of a loop node, and none of another', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const { nodes } = graphModel(graph, initialState(graph, focusAt(graph, 2, 5)!)); // %m
    const levels = (id: string) => nodes.find((n) => n.id === id)!.loopLevels;
    expect(levels(nodeKey(opAt(graph, 3)))).toEqual({ producer: 2, consumer: 1 });
    expect(levels(nodeKey(argNamed(graph, '%x')))).toBeUndefined();
  });

  it('keeps each way its own levels', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const { producers, consumers } = directionLevels(graph, opAt(graph, 2));
    expect(producers.get(nodeKey(opAt(graph, 3)))).toBe(2);
    expect(consumers.get(nodeKey(opAt(graph, 3)))).toBe(1);
    expect(consumers.has(nodeKey(argNamed(graph, '%init')))).toBe(false);
  });

  it('counts a shown loop node both ways in the shown levels', () => {
    const graph = buildGraph(LOOP.join('\n'));
    // Focus %m shows %acc and %x above it and %next below it.
    const state = initialState(graph, focusAt(graph, 2, 5)!);
    // %acc is producer 1 and consumer 2; %next consumer 1 and producer 2.
    expect(shownLevels(graph, state)).toEqual({ producers: 2, consumers: 2 });
  });

  it('expands both ways from a loop badge, and collapses both once both are expanded', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const next = opAt(graph, 3);
    const start = initialState(graph, focusAt(graph, 2, 5)!);
    const both = toggleLoop(graph, start, next);
    expect(isExpanded(both, next, 'producers')).toBe(true);
    expect(isExpanded(both, next, 'consumers')).toBe(true);
    const none = toggleLoop(graph, both, next);
    expect(isExpanded(none, next, 'producers')).toBe(false);
    expect(isExpanded(none, next, 'consumers')).toBe(false);
    // One way expanded: the click adds the other.
    const whole = { node: next, value: undefined, operand: undefined };
    const one = toggleLoop(graph, expandProducers(graph, none, whole), next);
    expect(isExpanded(one, next, 'producers')).toBe(true);
    expect(isExpanded(one, next, 'consumers')).toBe(true);
  });

  it('tints a loop node in its own colour with one level', () => {
    const graph = buildGraph(LOOP.join('\n'));
    const state = initialState(graph, focusAt(graph, 2, 5)!);
    const tint = nodeTint(graph, state, opAt(graph, 3));
    expect(tint).toEqual({ role: 'loop', level: 1 });
    expect(badgeText({ ...tint, chainEnd: false, expanded: false })).toBe('↻1');
    const loop = levelColors('loop', 1, 'dark').foreground;
    expect(loop).not.toBe(levelColors('producer', 1, 'dark').foreground);
    expect(loop).not.toBe(levelColors('consumer', 1, 'dark').foreground);
  });

  it("tints an opened loop node's body both ways, from where the data enters and back from where it leaves", () => {
    const graph = buildGraph(
      [
        'func.func @f(%init: f32, %x: f32, %lb: index, %ub: index, %s: index) -> f32 {', // 0
        '  %r = scf.for %i = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 1
        '    %m = arith.mulf %acc, %x : f32', // 2
        '    %in = scf.for %j = %lb to %ub step %s iter_args(%b = %m) -> (f32) {', // 3
        '      %t = arith.addf %b, %x : f32', // 4
        '      scf.yield %t : f32', // 5
        '    }', // 6
        '    scf.yield %in : f32', // 7
        '  }', // 8
        '  return %r : f32', // 9
        '}', // 10
      ].join('\n'),
    );
    const inner = opAt(graph, 3);
    let state = initialState(graph, focusAt(graph, 2, 5)!); // %m
    // The inner loop uses %m and its result is carried back into %acc, so into %m.
    expect(nodeTint(graph, state, inner).role).toBe('loop');
    state = openRegion(graph, state, { node: inner, value: undefined, operand: undefined });
    const tint = (node: Node) => nodeTint(graph, state, node);
    // In from %b, bound to %m: ↻1.1, ↻1.2, ↻1.3.
    expect(tint(argNamed(graph, '%b'))).toEqual({ role: 'loop', level: 1, steps: [1] });
    expect(tint(opAt(graph, 4))).toEqual({ role: 'loop', level: 1, steps: [2] });
    expect(tint(opAt(graph, 5))).toEqual({ role: 'loop', level: 1, steps: [3] });
  });
});
