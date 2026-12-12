import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandConsumers } from '../../src/core/nav/actions';
import { computeRoles, consumerPoints, producerNeighbours } from '../../src/core/nav/dataflow';
import { initialState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { memoryFlow } from '../../src/core/ssa/memory';

/** Each reader's writers, by op name and line, with the buffer named at the read. */
function deps(text: string[]): string[] {
  const graph = buildGraph(text.join('\n'));
  const flow = memoryFlow(graph);
  const at = (op: { name: string; startLine: number }) => `${op.name}@${op.startLine}`;
  return [...flow.writers].flatMap(([reader, list]) =>
    list.map((d) => `${at(reader)} <- ${at(d.op)} (${d.buffer.name})`),
  );
}

describe('memoryFlow', () => {
  it('links a read to the last write of the same buffer before it, through views', () => {
    expect(
      deps([
        'func.func @f(%m: memref<4xf32>, %v: f32, %i: index) {',
        '  memref.store %v, %m[%i] : memref<4xf32>', // 1
        '  %a = memref.assume_alignment %m, 64 : memref<4xf32>', // 2
        '  %x = memref.load %a[%i] : memref<4xf32>', // 3
        '  memref.store %x, %m[%i] : memref<4xf32>', // 4
        '  %y = memref.load %m[%i] : memref<4xf32>', // 5
        '  %d = memref.dim %m, %i : memref<4xf32>', // 6
        '  return',
        '}',
      ]),
    ).toEqual(['memref.load@3 <- memref.store@1 (%a)', 'memref.load@5 <- memref.store@4 (%m)']);
  });

  it("treats outs as written and read, ins as read, and a loop's writes as the loop's", () => {
    expect(
      deps([
        'func.func @f(%a: memref<8xf32>, %b: memref<8xf32>, %c: index) {', // 0
        '  %0 = scf.for %i = %c to %c step %c iter_args(%acc = %b) -> (memref<8xf32>) {', // 1
        '    %s = memref.subview %acc[%i] [1] [1] : memref<8xf32> to memref<1xf32>', // 2
        '    linalg.generic ins(%a : memref<8xf32>) outs(%s : memref<1xf32>) {', // 3
        '    ^bb0(%in: f32, %out: f32):',
        '      linalg.yield %in : f32',
        '    }',
        '    scf.yield %acc : memref<8xf32>', // 7
        '  }',
        '  linalg.generic ins(%0 : memref<8xf32>) outs(%a : memref<8xf32>) {', // 9
        '  ^bb0(%in: f32, %out: f32):',
        '    linalg.yield %in : f32',
        '  }',
        '  return',
        '}',
      ]),
    ).toEqual(['linalg.generic@9 <- scf.for@1 (%0)']);
  });

  it('ignores values that are not buffers and never throws on odd IR', () => {
    expect(deps(['%0 = arith.addf %a, %a : f32', '%1 = arith.addf %0, %0 : f32'])).toEqual([]);
    expect(deps(['memref.store %v, %m[%i]', '}', '%x = memref.load'])).toEqual([]);
  });
});

describe('memory in navigation', () => {
  const text = [
    'func.func @f(%m: memref<4xf32>, %v: f32, %i: index) -> f32 {',
    '  memref.store %v, %m[%i] : memref<4xf32>', // 1
    '  %x = memref.load %m[%i] : memref<4xf32>', // 2
    '  return %x : f32',
    '}',
  ];
  const store = (g: ReturnType<typeof buildGraph>) => ({
    kind: 'op' as const,
    op: g.structure.ops.find((o) => o.name === 'memref.store')!,
  });
  const load = (g: ReturnType<typeof buildGraph>) => ({
    kind: 'op' as const,
    op: g.structure.ops.find((o) => o.name === 'memref.load')!,
  });

  it("makes a writer's readers its consumers and its writers a reader's producers", () => {
    const g = buildGraph(text.join('\n'));
    expect(consumerPoints(g, store(g)).map((p) => p.kind)).toEqual(['memory']);
    expect(producerNeighbours(g, load(g)).map((n) => n.kind === 'op' && n.op.name)).toContain(
      'memref.store',
    );
    expect(computeRoles(g, store(g)).get(`op:${load(g).op.id}`)).toBe('consumer');
    let state = initialState(g, { node: store(g), value: undefined });
    state = expandConsumers(g, state, { node: store(g), value: undefined, operand: undefined });
    expect(visibleNodes(g, state).has(`op:${load(g).op.id}`)).toBe(true);
    // The graph draws it as a memory edge named after the buffer.
    const edge = graphModel(g, state).edges.find((e) => e.kind === 'memory');
    expect(edge).toEqual({
      source: `op:${store(g).op.id}`,
      target: `op:${load(g).op.id}`,
      kind: 'memory',
      value: '%m',
    });
  });

  it('follows SSA edges only when memory is left out', () => {
    const g = buildGraph(text.join('\n'), { memory: false });
    expect(consumerPoints(g, store(g))).toEqual([]);
    expect(producerNeighbours(g, load(g)).map((n) => n.kind === 'op' && n.op.name)).not.toContain(
      'memref.store',
    );
  });
});
