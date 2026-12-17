import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  definitionAt,
  expandLevels,
  expandProducers,
  openRegion,
  targetAt,
  wholeGraph,
} from '../../src/core/nav/actions';
import {
  consumerPoints,
  type Node,
  nodeKey,
  producerNeighbours,
} from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { type LineStyles, lineStyles } from '../../src/core/nav/lineStyles';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { memoryFlow } from '../../src/core/ssa/memory';
import type { Op } from '../../src/core/ssa/structure';
import { badgeText } from '../../src/ui/nav/badgeText';
import { caseGraph, graphOf } from './memrefCases';

/** `5 %m <- 3 link as %s`: where the op at a line gets a memref from; `def` for where its name is defined. */
function uses(graph: SsaGraph): string[] {
  return [...memoryFlow(graph).uses]
    .sort(([a], [b]) => a.id - b.id)
    .flatMap(([op, values]) =>
      [...values].flatMap(([value, sources]) =>
        sources.map(({ op: from, way, as }) => {
          const how = way === 'line' ? '' : ` ${way} as ${as.name}`;
          return `${op.startLine} ${value.name} <- ${from ? from.startLine : 'def'}${how}`;
        }),
      ),
    );
}

/** `3 -> 2 %m`: the ops whose changes leave their region. */
function exits(graph: SsaGraph): string[] {
  return [...memoryFlow(graph).exits].map(
    ([op, exit]) =>
      `${op.startLine} -> ${exit.owner.startLine} ${exit.names.map((n) => n.name).join(' ')}`,
  );
}

const opAt = (graph: SsaGraph, line: number): Op =>
  graph.structure.ops.find((op) => op.startLine === line)!;

describe('where a memref an op uses comes from, case by case', () => {
  it.each<[number, string, string[], string[]?]>([
    [1, 'read, never modified', ['2 %m <- def', '3 %m <- def']],
    [2, 'modified, then read', ['2 %m <- def', '3 %m <- 2']],
    [3, 'modified twice, then read', ['2 %m <- def', '3 %m <- 2', '4 %m <- 3']],
    [4, 'read, modified, read again', ['2 %m <- def', '3 %m <- def', '4 %m <- 3']],
    [5, 'used many times', ['2 %m <- def', '3 %m <- 2', '4 %m <- 2', '5 %m <- 2']],
    [6, 'never used after', ['2 %m <- def']],
    [7, 'returned by an op', ['2 %m <- def']],
    [8, 'copy', ['3 %m <- def', '3 %n <- def', '4 %m <- def', '5 %n <- 3']],
    [
      9,
      'copy of a modified one',
      ['3 %m <- def', '4 %m <- 3', '4 %n <- def', '5 %m <- 3', '6 %n <- 4'],
    ],
    [10, 'stored inside another', ['3 %m <- def', '3 %n <- def', '4 %m <- def', '5 %n <- 3']],
    [11, 'linalg, closed', ['3 %m <- def', '3 %mw <- def', '3 %n <- def', '4 %n <- 3'], []],
    [12, 'read and modified by one op', ['2 %m <- def', '3 %m <- 2']],
    [
      13,
      'two modified by one op',
      ['3 %m <- def', '3 %n <- def', '7 %m <- 3', '8 %n <- 3'],
      ['5 -> 3 %m %n'],
    ],
    [14, 'also returns something else', ['2 %m <- def', '3 %m <- 2']],
    [15, 'contents not used', ['2 %m <- def', '3 %m <- 2', '4 %m <- def', '5 %m <- def']],
    [16, 'view made after the change', ['2 %m <- def', '3 %m <- 2', '4 %s <- def']],
    [17, 'through one view', ['2 %m <- def', '3 %s <- def', '4 %s <- 3']],
    [
      18,
      'through a view, read through the original',
      ['2 %m <- def', '3 %s <- def', '4 %m <- def', '4 %m <- 3 link as %s'],
    ],
    [
      19,
      'through the original, read through an older view',
      ['2 %m <- def', '3 %m <- def', '4 %s <- def', '4 %s <- 3 link as %m'],
    ],
    [
      20,
      'through one view, read through another',
      ['2 %m <- def', '3 %m <- def', '4 %a <- def', '5 %b <- def', '5 %b <- 4 link as %a'],
    ],
    [
      21,
      'each half through its view',
      [
        '2 %m <- def',
        '3 %m <- def',
        '4 %a <- def',
        '5 %b <- def',
        '5 %b <- 4 link as %a',
        '6 %m <- def',
        '6 %m <- 5 link as %b',
      ],
    ],
    [22, 'loop only reads', ['2 %m <- def', '3 %m <- def', '5 %m <- def']],
    [23, 'loop modifies', ['2 %m <- def', '3 %m <- def', '5 %m <- 2'], ['3 -> 2 %m']],
    [
      24,
      'loop reads the previous iteration',
      ['2 %m <- def', '3 %m <- def', '3 %m <- 5 next as %m', '5 %m <- def', '7 %m <- 2'],
      ['5 -> 2 %m'],
    ],
    [
      25,
      'nested loops',
      ['2 %m <- def', '3 %m <- def', '4 %m <- def', '7 %m <- 2'],
      ['3 -> 2 %m', '4 -> 3 %m'],
    ],
    [
      26,
      'loop carries and returns it',
      [
        '2 %m <- def',
        '3 %acc <- def',
        '4 %acc <- 3',
        '6 %0 <- def',
        '7 %m <- def',
        '7 %m <- 2 link as %0',
      ],
    ],
    [27, 'made inside the loop', ['3 %m <- def', '4 %m <- 3']],
    [28, 'open linalg body', ['3 %m <- def', '3 %n <- def', '8 %n <- 3'], ['6 -> 3 %n']],
    [
      29,
      'loop modifies through a view made inside',
      ['2 %m <- def', '3 %m <- def', '4 %s <- def', '6 %m <- 2'],
      ['4 -> 2 %m'],
    ],
    [30, 'if without an else', ['2 %m <- def', '3 %m <- def', '5 %m <- 2'], ['3 -> 2 %m']],
    [
      31,
      'one branch modifies, the other reads',
      ['2 %m <- def', '3 %m <- def', '5 %m <- def', '7 %m <- 2'],
      ['3 -> 2 %m'],
    ],
    [
      32,
      'both branches modify',
      ['2 %m <- def', '3 %m <- def', '5 %m <- def', '7 %m <- 2'],
      ['3 -> 2 %m', '5 -> 2 %m'],
    ],
    [
      33,
      'one of two',
      ['3 %m <- def', '3 %n <- def', '4 %s <- def', '5 %m <- def', '5 %m <- 4 link as %s'],
    ],
    [34, 'call', ['2 %m <- def', '3 %m <- 2']],
    [35, 'IREE buffer loads and stores', ['2 %m <- def', '3 %m <- 2']],
    [36, 'two names for one binding', ['3 %a <- def', '4 %b <- def', '4 %b <- 3 link as %a']],
    [37, 'two arguments', ['1 %mw <- def', '2 %nw <- def']],
    [38, 'branches between blocks', ['4 %m <- def', '7 %m <- 4', '10 %m <- 7']],
  ])('%i: %s', (number, _, expected, left = []) => {
    const graph = caseGraph(number);
    expect(uses(graph)).toEqual(expected);
    expect(exits(graph).sort()).toEqual(left);
  });
});

describe('memoryFlow', () => {
  const store = 'memref.store %v, %m[%i] : memref<8xf32>';
  const load = '%x = memref.load %m[%i] : memref<8xf32>';
  const alloc = '%m = memref.alloc() : memref<8xf32>';

  it('takes what an op loads for no memref, though the type it prints is one', () => {
    const graph = graphOf([alloc, load, 'test.use %x, %m : f32, memref<8xf32>']);
    const [use] = [...memoryFlow(graph).modifies].map(([, names]) => [...names]);
    expect(use?.map((v) => v.name)).toEqual(['%m']);
  });

  it('assumes an unknown op modifies its memrefs only when it returns nothing', () => {
    const type = 'memref<8xf32>';
    expect(uses(graphOf([alloc, `test.op %m : ${type}`, load]))).toContain('3 %m <- 2');
    expect(uses(graphOf([alloc, `%r = test.op %m : (${type}) -> f32`, load]))).toContain(
      '3 %m <- def',
    );
    // A call may, whatever it returns; a return or an old assume_alignment doesn't.
    expect(uses(graphOf([alloc, `%r = func.call @g(%m) : (${type}) -> f32`, load]))).toContain(
      '3 %m <- 2',
    );
    expect(uses(graphOf([alloc, `memref.assume_alignment %m, 64 : ${type}`, load]))).toContain(
      '3 %m <- def',
    );
  });

  it('links a change made before the loop into a view used in it, for the loop too', () => {
    const graph = graphOf([
      alloc,
      '%s = memref.cast %m : memref<8xf32> to memref<?xf32>',
      store,
      'scf.for %k = %lb to %ub step %c1 {',
      '  %x = memref.load %s[%k] : memref<?xf32>',
      '}',
    ]);
    const sources = ['%s <- def', '%s <- 3 link as %m'];
    expect(uses(graph)).toEqual(
      expect.arrayContaining(sources.flatMap((s) => [`4 ${s}`, `5 ${s}`])),
    );
  });

  it('carries a change to the next iteration only for a read before any change', () => {
    const loop = (...body: string[]) =>
      uses(graphOf([alloc, 'scf.for %k = %lb to %ub step %c1 {', ...body, '}'])).filter((s) =>
        s.includes('next'),
      );
    expect(loop(store, load)).toEqual([]);
    // Through a view made in the loop: to the op that makes it.
    const view = '%s = memref.cast %m : memref<8xf32> to memref<?xf32>';
    const write = 'memref.store %v, %s[%i] : memref<?xf32>';
    expect(loop(view, '%x = memref.load %s[%i] : memref<?xf32>', write)).toEqual([
      '3 %m <- 5 next as %s',
    ]);
    expect(loop(view, write)).toEqual([]);
    // A matmul adds to its outs; a fill doesn't read them.
    const outs = 'ins(%mw : memref<8xf32>) outs(%m : memref<8xf32>)';
    expect(loop(`linalg.matmul ${outs}`, store)).toEqual(['3 %m <- 4 next as %m']);
    expect(loop('linalg.fill ins(%v : f32) outs(%m : memref<8xf32>)', store)).toEqual([]);
  });

  it('has no next iteration for a parallel loop', () => {
    const graph = graphOf([alloc, 'scf.forall (%k) in (8) {', load, store, '}', load]);
    expect(uses(graph)).toEqual(['2 %m <- def', '3 %m <- def', '4 %m <- def', '6 %m <- 2']);
  });

  it('goes from one region of a while loop on to the other, and round', () => {
    const graph = graphOf([
      alloc,
      'scf.while : () -> () {',
      load,
      '  %c = arith.cmpf olt, %x, %v : f32',
      '  scf.condition(%c)',
      '} do {',
      store,
      '  scf.yield',
      '}',
    ]);
    expect(uses(graph)).toContain('3 %m <- 7 next as %m');
    expect(
      memoryFlow(graph)
        .readers.get(opAt(graph, 7))
        ?.map((r) => r.op.startLine),
    ).toEqual([3]);
  });

  it('ignores values that are not buffers and never throws on odd IR', () => {
    const of = (...text: string[]) => uses(buildGraph(text.join('\n')));
    expect(of('%0 = arith.addf %a, %a : f32', '%1 = arith.addf %0, %0 : f32')).toEqual([]);
    expect(of('memref.store %v, %m[%i]', '}', '%x = memref.load')).toEqual([]);
    expect(of('%m = memref.cast %m : memref<4xf32> to memref<?xf32>')).toEqual(['0 %m <- def']);
  });
});

/** The text view with a focus at a line, every level expanded: each line's badge, 1 first; `!` ends a chain. */
function badges(graph: SsaGraph, focusLine: number, opened: number[] = []): (string | undefined)[] {
  const start = focusAt(graph, focusLine, graph.structure.scanned.lines[focusLine]!.search(/\S/))!;
  let state = initialState(graph, start);
  for (const way of ['producers', 'consumers'] as const)
    state = expandLevels(graph, state, start.node, way, 'all');
  for (const line of opened)
    state = openRegion(graph, state, {
      node: { kind: 'op', op: opAt(graph, line) },
      value: undefined,
      operand: undefined,
    });
  const styles = stylesOf(graph, state);
  const last = graph.structure.scanned.lines.length - 1;
  return Array.from({ length: last - 1 }, (_, i) => {
    const badge = styles.badges.get(i + 2);
    return (
      badge &&
      badgeText(badge).replace(/[△▲]/, '▲').replace(/[▽▼]/, '▼') + (badge.chainEnd ? '!' : '')
    );
  });
}

function stylesOf(graph: SsaGraph, state: NavState): LineStyles {
  const { lines, rendered } = layoutView(graph, state);
  return lineStyles(graph, state, lines, rendered);
}

describe('levels along the chain', () => {
  it.each<[number, string, number, (string | undefined)[], number[]?]>([
    [2, 'focus on %x', 3, ['▲2!', '▲1', '◆']],
    [2, 'focus on %m', 1, ['◆', '▼1', '▼2!']],
    [3, 'focus on %x', 4, ['▲3!', '▲2', '▲1', '◆']],
    [18, 'focus on %x', 4, ['▲1!', '▲2', '▲1', '◆']],
    [19, 'focus on %x', 4, ['▲2!', '▲1', '▲1', '◆']],
    [23, 'focus on %y, loop closed', 5, ['▲2!', '▲1', undefined, undefined, '◆']],
    [23, 'focus on %y, loop open', 5, ['▲2!', '▲1', '▲1.1', undefined, '◆'], [2]],
    [24, 'focus on %x', 3, ['▲1!', '▼3', '◆', '↻1', '↻1', undefined, '▼4!']],
    [29, 'focus on %y, loop open', 6, ['▲2!', '▲1', '▲1.2', '▲1.1', undefined, '◆'], [2]],
    [35, 'focus on %u', 3, ['▲2!', '▲1', '◆']],
  ])('case %i, %s', (number, _, focus, expected, opened) => {
    expect(badges(caseGraph(number), focus, opened)).toEqual(expected);
  });

  it('marks the way into an open consumer loop through memory', () => {
    const graph = graphOf([
      '%m = memref.alloc() : memref<8xf32>',
      'memref.store %v, %m[%i] : memref<8xf32>',
      'scf.for %k = %lb to %ub step %c1 {',
      '  %x = memref.load %m[%k] : memref<8xf32>',
      '  %z = arith.negf %x : f32',
      '}',
    ]);
    expect(badges(graph, 2, [3]).slice(2, 5)).toEqual(['▼1!', '▼1.1', '▼1.2!']);
  });
});

describe('the label of a memref last modified under another name', () => {
  /** Each label after its line, in the editor's numbers: the header line and the function's come first. */
  const labels = (graph: SsaGraph, opened: number[] = []): string[] => {
    let state = wholeGraph(graph, initialState(graph, undefined));
    for (const line of opened)
      state = openRegion(graph, state, {
        node: { kind: 'op', op: opAt(graph, line) },
        value: undefined,
        operand: undefined,
      });
    return [...stylesOf(graph, state).modifiedLabels].map(([line, text]) => `${line + 1}: ${text}`);
  };

  it.each<[number, string[], number[]?]>([
    [2, []],
    [18, ['6: ← %m as %s at line 5']],
    [19, ['6: ← %s as %m at line 5']],
    [20, ['7: ← %b as %a at line 6']],
    [21, ['7: ← %b as %a at line 6', '8: ← %m as %b at line 7']],
    [23, [], [2]],
    [24, [], [2]],
    [26, ['9: ← %m as %0 at line 4']],
    [26, ['9: ← %m as %0 at line 4'], [2]],
    // A closed loop has no linking line either.
    [29, []],
    [29, ['8: ← %m as %s at line 6'], [2]],
    [33, ['7: ← %m as %s at line 6']],
    [36, ['6: ← %b as %a at line 5']],
  ])('case %i: %j, opened: %j', (number, expected, opened) => {
    expect(labels(caseGraph(number), opened)).toEqual(expected);
  });

  it('is on a closed loop for a memref used in it, and on the op in it once that is shown', () => {
    const graph = graphOf([
      '%m = memref.alloc() : memref<8xf32>',
      '%s = memref.cast %m : memref<8xf32> to memref<?xf32>',
      'memref.store %v, %m[%i] : memref<8xf32>',
      'scf.for %k = %lb to %ub step %c1 {',
      '  %x = memref.load %s[%k] : memref<?xf32>',
      '}',
    ]);
    expect(labels(graph)).toEqual(['6: ← %s as %m at line 5']);
    expect(labels(graph, [4])).toEqual(['7: ← %s as %m at line 5']);
  });
});

describe('memory in navigation', () => {
  const at = (graph: SsaGraph, line: number): Node => ({ kind: 'op', op: opAt(graph, line) });
  const keys = (nodes: Iterable<Node>) => [...nodes].map(nodeKey);

  it('shows what last modified a memref with Expand This Operand, and only the definition with Go to Definition', () => {
    const graph = caseGraph(18);
    const bare: NavState = { ...initialState(graph, focusAt(graph, 4, 0)!), points: new Map() };
    const column = graph.structure.scanned.lines[4]!.indexOf('%m');
    const operand = expandProducers(graph, bare, targetAt(graph, 4, column)!);
    const shown = (state: NavState) => [...visibleNodes(graph, state).keys()].sort();
    expect(shown(operand)).toEqual(keys([at(graph, 1), at(graph, 3), at(graph, 4)]).sort());
    const definition = definitionAt(graph, bare, 4, column, () => false);
    expect(definition?.value.name).toBe('%m');
    expect(shown(definition!.state!)).toEqual(keys([at(graph, 1), at(graph, 4)]).sort());
  });

  it('leads from a loop argument to what last modified its operand and to what comes round', () => {
    const graph = caseGraph(26);
    const acc = graph.values.find((v) => v.name === '%acc')!;
    expect(keys(producerNeighbours(graph, { kind: 'argument', value: acc }))).toEqual(
      keys([at(graph, 1), at(graph, 3)]),
    );
  });

  it('follows SSA edges only when memory is left out (case 41)', () => {
    const graph = caseGraph(41, false);
    expect(consumerPoints(graph, at(graph, 2))).toEqual([]);
    expect(keys(producerNeighbours(graph, at(graph, 3)))).toContain(nodeKey(at(graph, 1)));
    expect(keys(producerNeighbours(graph, at(graph, 3)))).not.toContain(nodeKey(at(graph, 2)));
  });

  it('draws one line from the op that modified a memref, and none from the definition', () => {
    const graph = caseGraph(2);
    const edges = graphModel(graph, wholeGraph(graph, initialState(graph, undefined)))
      .edges.filter((e) => e.value === '%m')
      .map((e) => `${e.source}>${e.target} ${e.kind}`);
    const [alloc, store, load] = keys([at(graph, 1), at(graph, 2), at(graph, 3)]);
    expect(edges).toEqual([`${alloc}>${store} use`, `${store}>${load} use`]);
  });
});
