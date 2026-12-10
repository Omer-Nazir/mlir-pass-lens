import { describe, expect, it } from 'vitest';
import { computeRoles, nodeKey } from '../../src/core/nav/dataflow';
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
  const state = initialState(graph, focusAt(graph, line, column)!, 'gaps');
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
});

describe('lineStyles', () => {
  it('badges an op on its first line and colours its lines by role', () => {
    const { styles, rendered } = setup(3, 2);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.badges.get(at(3))).toBe('focus');
    expect(styles.badges.get(at(1))).toBe('producer');
    expect(styles.badges.get(at(4))).toBe('consumer');
    expect(styles.roleLines.get(at(7))).toBe('consumer'); // the region's closing line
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
    expect(styles.regionBars.get(at(5))).toBe('consumer');
  });

  it('shows expansion state in the gutter', () => {
    const { styles, rendered } = setup(3, 2);
    const at = (l: number) => rendered.docLineOf.get(l)!;
    expect(styles.gutter.get(at(3))).toEqual({ up: 'filled', down: 'filled' });
    expect(styles.gutter.get(at(1))).toEqual({ up: 'outline', down: 'outline' });
    expect(styles.gutter.get(at(4))).toEqual({ up: 'outline', down: 'outline' });
  });

  it('puts a block argument focus badge on the argument name', () => {
    const { styles, rendered } = setup(0, 14);
    expect(styles.argumentBadges).toEqual([
      { line: rendered.docLineOf.get(0), start: 13, end: 15, role: 'focus' },
    ]);
  });
});
