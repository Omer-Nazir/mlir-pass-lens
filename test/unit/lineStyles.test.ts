import { describe, expect, it } from 'vitest';
import { expandConsumers, expandProducers, openRegion, targetAt } from '../../src/core/nav/actions';
import { computeLevels, computeRoles, nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { lineStyles } from '../../src/core/nav/lineStyles';
import { initialState } from '../../src/core/nav/navState';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: f32) -> f32 {', // 0
  '  %0 = arith.addf %a, %a : f32', // 1
  '  %side = arith.negf %0 : f32', // 2
  '  %1 = arith.mulf %0, %0 : f32', // 3
  '  %2 = scf.execute_region -> f32 {', // 4
  '    %in = arith.addf %1, %1 : f32', // 5
  '    scf.yield %in : f32', // 6
  '  }', // 7
  '  return %2 : f32', // 8
  '}', // 9
];

function setup(line: number, column: number) {
  const graph = buildGraph(TEXT.join('\n'));
  const state = initialState(graph, focusAt(graph, line, column)!);
  const { lines, rendered } = layoutView(graph, state);
  return { graph, state, styles: lineStyles(graph, state, lines, rendered), rendered };
}

describe('roles', () => {
  it('assigns focus, transitive producers, consumers and related by data flow', () => {
    const graph = buildGraph(TEXT.join('\n'));
    const focus = focusAt(graph, 3, 2)!; // %1
    const roles = computeRoles(graph, focus.node);
    const role = (line: number) =>
      roles.get(
        nodeKey({ kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! }),
      ) ?? 'related';
    expect(role(3)).toBe('focus');
    expect(role(1)).toBe('producer');
    expect(role(4)).toBe('consumer'); // captures %1
    expect(role(8)).toBe('consumer');
    expect(role(2)).toBe('related'); // another user of a producer
    const arg = graph.values.find((v) => v.name === '%a')!;
    expect(roles.get(nodeKey({ kind: 'argument', value: arg }))).toBe('producer');
  });

  it('levels producers and consumers by their fewest data-flow steps from the focus', () => {
    const graph = buildGraph(TEXT.join('\n'));
    const focus = focusAt(graph, 3, 2)!; // %1
    const levels = computeLevels(graph, focus.node);
    const level = (line: number) =>
      levels.get(
        nodeKey({ kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! }),
      );
    expect(level(1)).toBe(1); // %0, an operand of %1
    expect(level(4)).toBe(1); // captures %1
    expect(level(8)).toBe(2); // returns %2
    expect(level(2)).toBeUndefined(); // related
    expect(levels.has(nodeKey(focus.node))).toBe(false);
    const arg = graph.values.find((v) => v.name === '%a')!;
    expect(levels.get(nodeKey({ kind: 'argument', value: arg }))).toBe(2);
  });
});

describe('lineStyles', () => {
  it('badges an op on its first line and colours its lines by role', () => {
    const { styles, rendered } = setup(3, 2);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.badges.get(at(3))?.role).toBe('focus');
    expect(styles.badges.get(at(1))?.role).toBe('producer');
    expect(styles.badges.get(at(4))?.role).toBe('consumer');
    expect(styles.roleLines.get(at(7))?.role).toBe('consumer'); // the region's closing line
    expect(styles.badges.has(at(7))).toBe(false);
  });

  it('dims context lines and marks the use site in the capturing op role', () => {
    const { styles, rendered } = setup(3, 2);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.context.has(at(0))).toBe(true);
    // Both uses of %1 on the line are underlined.
    expect(styles.useSites.map((u) => [u.line, u.role])).toEqual([
      [at(5), 'consumer'],
      [at(5), 'consumer'],
    ]);
    expect(styles.regionBars.get(at(5))?.role).toBe('consumer');
  });

  it('gives producers and consumers their level, the fewest steps from the focus', () => {
    const { styles, rendered } = setup(3, 2);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    const badge = (role: string, level: number | undefined) => ({
      role,
      level,
      expanded: false,
      chainEnd: false,
    });
    expect(styles.badges.get(at(3))).toEqual(badge('focus', undefined));
    expect(styles.badges.get(at(1))).toEqual(badge('producer', 1));
    expect(styles.badges.get(at(4))).toEqual(badge('consumer', 1));
    expect(styles.roleLines.get(at(1))).toEqual({ role: 'producer', level: 1 });
  });

  it('puts a block argument focus badge on the argument name', () => {
    const { styles, rendered } = setup(0, 14);
    expect(styles.argumentBadges).toEqual([
      { line: rendered.docLineOf.get(0), start: 13, end: 15, role: 'focus', chainEnd: false },
    ]);
    expect(styles.roleLines.get(rendered.docLineOf.get(0)!)?.role).toBe('focus');
  });

  it('marks a producer with no producers and a consumer with no consumers as chain ends', () => {
    const { styles, rendered } = setup(1, 2); // %0: from %a, used by %side and %1
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.argumentBadges.map((a) => [a.role, a.chainEnd])).toEqual([['producer', true]]);
    expect(styles.badges.get(at(2))?.chainEnd).toBe(true); // %side has no uses
    expect(styles.badges.get(at(3))?.chainEnd).toBe(false); // %1 feeds on
  });

  it('tints every line of a header its argument is declared in', () => {
    const DISPATCH = [
      'func.func @f(%x: f32) -> f32 {', // 0
      '  %r = flow.dispatch.workgroups(%x) : (f32) -> f32 =', // 1
      '      (%a: f32, %out: f32) {', // 2
      '    %v = arith.negf %a : f32', // 3
      '    flow.return', // 4
      '  }',
      '  return %r : f32',
      '}',
    ];
    const graph = buildGraph(DISPATCH.join('\n'));
    const state = initialState(graph, focusAt(graph, 3, 5)!); // %v: its producer is %a
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.roleLines.get(at(1))?.role).toBe('producer');
    expect(styles.roleLines.get(at(2))?.role).toBe('producer');
  });

  it('badges every visible argument declared on one line, in source order', () => {
    const SHARED = [
      'func.func @f(%x: f32, %y: f32) -> f32 {', // 0
      '  %r = flow.dispatch.workgroups(%x, %y) : (f32, f32) -> f32 =', // 1
      '      (%a: f32, %b: f32, %out: f32) {', // 2
      '    %v = arith.addf %b, %a : f32', // 3
      '    flow.return', // 4
      '  }',
      '  return %r : f32',
      '}',
    ];
    const graph = buildGraph(SHARED.join('\n'));
    const state = initialState(graph, focusAt(graph, 3, 5)!);
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const header = rendered.docLineOf.get(2)!;
    const names = styles.argumentBadges
      .filter((b) => b.line === header)
      .map((b) => SHARED[2]!.slice(b.start, b.end));
    expect(names).toEqual(['%a', '%b']);
  });

  it('sums up a line of arguments by the one closest to the focus', () => {
    const CLOSE = [
      'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
      '  %x = arith.negf %b : f32', // 1
      '  %y = arith.addf %x, %a : f32', // 2
      '  return %y : f32', // 3
      '}',
    ];
    const graph = buildGraph(CLOSE.join('\n'));
    let state = initialState(graph, focusAt(graph, 2, 3)!);
    state = expandProducers(graph, state, targetAt(graph, 1, 3)!); // %x's producer %b, level 2
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const summary = styles.argumentSummaries.get(rendered.docLineOf.get(0)!);
    expect(summary).toMatchObject({ role: 'producer', level: 1 });
  });

  it('tints a signature line in its strongest argument tint, but not the block label of a closed region', () => {
    const SIGNATURE = [
      'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
      '  %x = arith.negf %a : f32', // 1
      '  %y = linalg.generic ins(%x : f32) outs(%b : f32) {', // 2
      '  ^bb0(%in: f32, %out: f32):', // 3
      '    linalg.yield %in : f32', // 4
      '  } -> f32', // 5
      '  return %y : f32', // 6
      '}', // 7
    ];
    const graph = buildGraph(SIGNATURE.join('\n'));
    const state = initialState(graph, focusAt(graph, 2, 3)!); // %y
    const { lines, rendered } = layoutView(graph, state);
    const styles = lineStyles(graph, state, lines, rendered);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    // %b feeds %y directly, %a through %x.
    expect(styles.roleLines.get(at(0))).toEqual({ role: 'producer', level: 1 });
    expect(styles.context.has(at(0))).toBe(false);
    expect(styles.roleLines.has(at(3))).toBe(false);
  });

  describe('block labels', () => {
    const GENERIC = [
      'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
      '  %y = linalg.generic ins(%a : f32) outs(%b : f32) {', // 1
      '  ^bb0(%in: f32,', // 2
      '       %out: f32):', // 3
      '    %n = arith.negf %in : f32', // 4
      '    %s = arith.addf %n, %out : f32', // 5
      '    linalg.yield %s : f32', // 6
      '  } -> f32', // 7
      '  return %y : f32', // 8
      '}', // 9
    ];
    const graph = buildGraph(GENERIC.join('\n'));
    const stylesOf = (state: ReturnType<typeof initialState>) => {
      const { lines, rendered } = layoutView(graph, state);
      const styles = lineStyles(graph, state, lines, rendered);
      const at = (l: number) => rendered.docLineOf.get(l)!;
      return { styles, role: (l: number) => styles.roleLines.get(at(l)), at };
    };

    it('tints all of a label in its strongest argument tint, with the op around it hidden', () => {
      let state = initialState(graph, focusAt(graph, 5, 5)!); // %s
      state = expandProducers(graph, state, targetAt(graph, 5, 5)!); // %n, %out
      state = expandProducers(graph, state, targetAt(graph, 4, 5)!); // %in, level 2
      const { styles, role, at } = stylesOf(state);
      expect(role(1)).toBeUndefined();
      expect(styles.regionBars.has(at(2))).toBe(false);
      expect(role(2)).toEqual({ role: 'producer', level: 1 }); // %out's, not %in's
      expect(role(3)).toEqual({ role: 'producer', level: 1 });
    });

    it('tints a label with the rest of an opened region', () => {
      let state = initialState(graph, focusAt(graph, 0, 14)!); // %a
      state = expandConsumers(graph, state, targetAt(graph, 0, 14)!);
      state = openRegion(graph, state, targetAt(graph, 1, 3)!);
      const { role } = stylesOf(state);
      expect(role(1)).toEqual({ role: 'consumer', level: 1 });
      expect(role(2)).toEqual({ role: 'consumer', level: 1, steps: [1] });
      expect(role(4)).toEqual({ role: 'consumer', level: 1, steps: [2] });
    });
  });
});

describe('argument labels in the view', () => {
  const GENERIC = [
    'func.func @g(%a: f32, %b: f32) -> f32 {', // 0
    '  %x = arith.negf %a : f32', // 1
    '  %y = linalg.generic ins(%x : f32) outs(%b : f32) {', // 2
    '  ^bb0(%in: f32, %out: f32):', // 3
    '    linalg.yield %in : f32', // 4
    '  } -> f32', // 5
    '  return %y : f32', // 6
    '}', // 7
  ];
  it('labels each bound region argument with its operand', () => {
    const graph = buildGraph(GENERIC.join('\n'));
    const state = initialState(graph, focusAt(graph, 4, 17)!); // %in
    const { lines, rendered } = layoutView(graph, state);
    const labels = lineStyles(graph, state, lines, rendered).argumentLabels;
    expect(labels.map((l) => l.text)).toEqual(['← %x', '← %b (out)']);
  });
});
