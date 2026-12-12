import { describe, expect, it } from 'vitest';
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
