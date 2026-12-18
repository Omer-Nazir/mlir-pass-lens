import { describe, expect, it } from 'vitest';
import { hideNode, targetAt, traceOptions } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { emphasisOf } from '../../src/core/nav/emphasis';
import { focusAt } from '../../src/core/nav/focusAt';
import { type LineTint, lineStyles } from '../../src/core/nav/lineStyles';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { keptSelection, selectedNodes } from '../../src/core/nav/selectedNodes';
import { toggled } from '../../src/core/nav/selection';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph } from '../../src/core/ssa/graph';

const graph = buildGraph(
  [
    'func.func @f(%a: f32) -> f32 {', // 0
    '  %0 = arith.addf %a, %a : f32', // 1
    '  %side = arith.negf %0 : f32', // 2
    '  %1 = arith.mulf %0, %0 : f32', // 3
    '  %2 = arith.negf %1 : f32', // 4
    '  %far = arith.negf %side : f32', // 5
    '  return %2 : f32', // 6
    '}', // 7
  ].join('\n'),
);

const node = (line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});
const key = (line: number) => nodeKey(node(line));
/** The focus is `%1`, shown with its direct producer `%0` and consumer `%2`. */
const state = initialState(graph, focusAt(graph, 3, 2)!);

function styles(at: NavState, selected: number, direct = false) {
  const { lines, rendered } = layoutView(graph, at);
  const emphasis = emphasisOf(graph, at, { id: key(selected), direct });
  const all = lineStyles(graph, at, lines, rendered, emphasis);
  // By source line: the document has a header line first.
  const bySource = <T>(map: Map<number, T>) =>
    new Map([...map].map(([line, value]) => [line - 1, value]));
  return {
    lines: bySource<LineTint>(all.roleLines),
    badges: bySource<LineTint>(all.badges),
    outlined: [...all.outlined].map((line) => line - 1),
  };
}

describe('the colours of a selection', () => {
  it('are about the node and its direct producers and consumers, shown by the view or not', () => {
    const { lines, outlined } = styles(state, 1); // %0
    expect(lines.get(1)).toMatchObject({ role: 'selected' });
    expect(lines.get(3)).toMatchObject({ role: 'consumer', level: undefined, outlined: true });
    expect(lines.get(2)).toMatchObject({ role: 'consumer', beyond: true }); // %side, not in the view
    expect(lines.get(0)).toMatchObject({ role: 'producer', beyond: true }); // %a
    expect(lines.get(4)).toMatchObject({ role: 'consumer', dull: true }); // %2, two steps on
    expect(lines.has(5)).toBe(false);
    expect(outlined).toEqual([3]);
  });

  it('keep the badges of other ops, so no text moves', () => {
    const { badges } = styles(state, 4); // %2
    expect(badges.get(1)).toMatchObject({ role: 'producer', level: 1, dull: true });
    expect(badges.get(4)).toMatchObject({ role: 'selected' });
  });

  it("show the focus's direct ones, and its own badge, when it is selected", () => {
    const { lines, outlined } = styles(state, 3, true);
    expect(lines.get(3)?.role).toBe('focus');
    expect(lines.get(3)?.dull).toBeUndefined();
    expect(lines.get(1)).toMatchObject({ role: 'producer' });
    expect(outlined).toEqual([]);
  });

  it('work with no focus, on any op', () => {
    const { lines } = styles(initialState(graph, undefined), 2); // %side
    expect([...lines].map(([line, tint]) => [line, tint.role]).sort()).toEqual([
      [1, 'producer'],
      [2, 'selected'],
      [5, 'consumer'],
    ]);
  });

  it('mark nothing for a node that does not exist', () => {
    expect(selectedNodes(graph, state, 'op:999').size).toBe(0);
  });
});

describe('the colours of a trace', () => {
  const traced = (() => {
    const found = traceOptions(graph, state, node(1), true); // %0 to %1
    if (found.kind !== 'directed') throw new Error(found.kind);
    return found.state;
  })();
  const { lines, rendered } = layoutView(graph, traced);

  it('keep those of its ops, and dull and fade the rest', () => {
    const all = lineStyles(graph, traced, lines, rendered, emphasisOf(graph, traced, undefined));
    // Document lines: one more than the source's.
    expect(all.roleLines.get(2)).toEqual({ role: 'producer', level: 1 });
    expect(all.roleLines.get(4)?.role).toBe('focus');
    expect(all.roleLines.get(5)).toMatchObject({ role: 'consumer', dull: true });
    expect(all.faded).toEqual([
      { start: 0, end: 1 },
      { start: 3, end: 3 },
      { start: 5, end: 8 },
    ]);
  });

  it('give way to a selection', () => {
    const emphasis = emphasisOf(graph, traced, { id: key(4), direct: false });
    const all = lineStyles(graph, traced, lines, rendered, emphasis);
    expect(all.roleLines.get(5)).toMatchObject({ role: 'selected' });
    expect(all.faded).toEqual([]);
    expect([...all.traceLines].sort()).toEqual([2, 4]);
  });

  it('are the usual ones without a trace', () => {
    expect(emphasisOf(graph, state, undefined)).toBeUndefined();
  });
});

describe('the colours of a co-focus', () => {
  const coFocus: NavState = { ...state, coFocus: new Map([1, 3].map((l) => [key(l), node(l)])) };
  const { lines, rendered } = layoutView(graph, coFocus);
  const of = (at: NavState, selected?: number) =>
    lineStyles(
      graph,
      at,
      lines,
      rendered,
      emphasisOf(
        graph,
        at,
        selected === undefined ? undefined : { id: key(selected), direct: false },
      ),
    );

  it('keep those of its ops, and dull the rest without fading it', () => {
    const all = of(coFocus);
    expect(all.roleLines.get(2)).toEqual({ role: 'producer', level: 1 });
    expect(all.roleLines.get(4)).toEqual({ role: 'focus', level: undefined });
    expect(all.roleLines.get(5)).toMatchObject({ role: 'consumer', dull: true });
    expect(all.faded).toEqual([]);
    expect([...all.coFocus].sort()).toEqual([2, 4]);
  });

  it('give way to a selection, which leaves the co-focus marked', () => {
    const all = of(coFocus, 4);
    expect(all.roleLines.get(5)).toMatchObject({ role: 'selected' });
    expect([...all.coFocus].sort()).toEqual([2, 4]);
  });
});

describe('a selection', () => {
  it('goes when the same node is selected again', () => {
    const selected = toggled(undefined, 'a', 'f');
    expect(selected).toEqual({ id: 'a', direct: false });
    expect(toggled(selected, 'a', 'f')).toBeUndefined();
    expect(toggled(selected, 'f', 'f')).toEqual({ id: 'f', direct: true });
  });

  it('stays while its node is shown, or never was', () => {
    const selection = { id: key(1), direct: false };
    const hidden = hideNode(graph, state, targetAt(graph, 4, 2)!); // %2
    expect(keptSelection(graph, state, hidden, selection)).toBe(selection);
    expect(keptSelection(graph, state, hidden, { id: key(4), direct: false })).toBeUndefined();
    const beyond = { id: key(2), direct: false };
    expect(keptSelection(graph, state, hidden, beyond)).toBe(beyond);
  });

  it('goes with the focus, and when a trace is made', () => {
    const selection = { id: key(1), direct: false };
    const refocused = initialState(graph, focusAt(graph, 4, 2)!);
    expect(keptSelection(graph, state, refocused, selection)).toBeUndefined();
    const traced = traceOptions(graph, state, node(1), true);
    if (traced.kind !== 'directed') throw new Error(traced.kind);
    expect(keptSelection(graph, state, traced.state, selection)).toBeUndefined();
    // Neither clearing it, nor another change while it stays.
    expect(keptSelection(graph, traced.state, state, selection)).toBe(selection);
    expect(keptSelection(graph, traced.state, { ...traced.state }, selection)).toBe(selection);
  });
});
