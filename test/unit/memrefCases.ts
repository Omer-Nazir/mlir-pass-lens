import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';

/**
 * The IR of each case the memref design of #56 names, by its number there:
 * https://github.com/omernazir-10xe/mlir-pass-lens/issues/56. Line 1 of a case
 * is the line after the function's header, as in the design's numbering.
 */
const T = 'memref<8xf32>';
const V = 'memref<4xf32, strided<[1], offset: ?>>';
const ALLOC = `%m = memref.alloc() : ${T}`;
const ALLOC_N = `%n = memref.alloc() : ${T}`;
const VIEW = (name: string, of: string, at: string) =>
  `%${name} = memref.subview %${of}[${at}] [4] [1] : ${T} to ${V}`;
const STORE = `memref.store %v, %m[%i] : ${T}`;
const STORE_VIEW = (name: string, value = 'v') => `memref.store %${value}, %${name}[%i] : ${V}`;
const LOAD = (name: string, of: string, type = T) => `%${name} = memref.load %${of}[%j] : ${type}`;
const FOR = 'scf.for %k = %lb to %ub step %c1 {';
const SUBSPAN = (name: string, binding: number) =>
  `%${name} = hal.interface.binding.subspan layout(<constants = 1, bindings = [#hal.pipeline.binding<storage_buffer>]>) binding(${binding}) alignment(64) flags("ReadOnly|Indirect") : ${T}`;

export const CASES: Record<number, string[]> = {
  1: [ALLOC, LOAD('x', 'm'), LOAD('y', 'm')],
  2: [ALLOC, STORE, LOAD('x', 'm')],
  3: [ALLOC, STORE, `memref.store %w, %m[%j] : ${T}`, LOAD('x', 'm')],
  4: [ALLOC, LOAD('x', 'm'), STORE, LOAD('y', 'm')],
  5: [ALLOC, STORE, LOAD('x', 'm'), LOAD('y', 'm'), `func.return %m : ${T}`],
  6: [ALLOC, STORE],
  7: [`%m = bufferization.to_buffer %t : tensor<8xf32> to ${T}`, LOAD('x', 'm')],
  8: [ALLOC, ALLOC_N, `memref.copy %m, %n : ${T} to ${T}`, LOAD('x', 'm'), LOAD('y', 'n')],
  9: [ALLOC, ALLOC_N, STORE, `memref.copy %m, %n : ${T} to ${T}`, LOAD('x', 'm'), LOAD('y', 'n')],
  10: [
    ALLOC,
    `%n = memref.alloc() : memref<4x${T}>`,
    `memref.store %m, %n[%i] : memref<4x${T}>`,
    LOAD('x', 'm'),
    LOAD('y', 'n', `memref<4x${T}>`),
  ],
  11: [ALLOC, ALLOC_N, `linalg.matmul ins(%m, %mw : ${T}, ${T}) outs(%n : ${T})`, LOAD('y', 'n')],
  12: [ALLOC, `linalg.exp ins(%m : ${T}) outs(%m : ${T})`, LOAD('x', 'm')],
  13: [
    ALLOC,
    ALLOC_N,
    `linalg.generic {iterator_types = ["parallel"]} outs(%m, %n : ${T}, ${T}) {`,
    '^bb0(%o1: f32, %o2: f32):',
    '  linalg.yield %v, %w : f32, f32',
    '}',
    LOAD('x', 'm'),
    LOAD('y', 'n'),
  ],
  14: [
    ALLOC,
    `%r = memref.atomic_rmw addf %v, %m[%i] : (f32, ${T}) -> f32`,
    LOAD('x', 'm'),
    '%z = arith.negf %r : f32',
  ],
  15: [ALLOC, STORE, LOAD('x', 'm'), `%d = memref.dim %m, %c0 : ${T}`, `memref.dealloc %m : ${T}`],
  16: [ALLOC, STORE, VIEW('s', 'm', '0'), LOAD('x', 's', V)],
  17: [ALLOC, VIEW('s', 'm', '0'), STORE_VIEW('s'), LOAD('x', 's', V)],
  18: [ALLOC, VIEW('s', 'm', '0'), STORE_VIEW('s'), LOAD('x', 'm')],
  19: [ALLOC, VIEW('s', 'm', '0'), STORE, LOAD('x', 's', V)],
  20: [ALLOC, VIEW('a', 'm', '0'), VIEW('b', 'm', '4'), STORE_VIEW('a'), LOAD('x', 'b', V)],
  21: [
    ALLOC,
    VIEW('a', 'm', '0'),
    VIEW('b', 'm', '4'),
    STORE_VIEW('a'),
    STORE_VIEW('b', 'w'),
    LOAD('x', 'm'),
  ],
  22: [ALLOC, FOR, `  ${LOAD('x', 'm')}`, '}', LOAD('y', 'm')],
  23: [ALLOC, FOR, `  ${STORE}`, '}', LOAD('y', 'm')],
  24: [
    ALLOC,
    FOR,
    `  ${LOAD('x', 'm')}`,
    '  %z = arith.addf %x, %v : f32',
    `  memref.store %z, %m[%i] : ${T}`,
    '}',
    LOAD('y', 'm'),
  ],
  25: [ALLOC, FOR, `  ${FOR.replace('%k', '%l')}`, `    ${STORE}`, '  }', '}', LOAD('y', 'm')],
  26: [
    ALLOC,
    `%0 = scf.for %k = %lb to %ub step %c1 iter_args(%acc = %m) -> (${T}) {`,
    `  memref.store %v, %acc[%k] : ${T}`,
    `  scf.yield %acc : ${T}`,
    '}',
    LOAD('x', '0'),
    LOAD('y', 'm'),
  ],
  27: [FOR, `  %m = memref.alloca() : ${T}`, `  ${STORE}`, `  ${LOAD('x', 'm')}`, '}'],
  28: [
    ALLOC,
    ALLOC_N,
    `linalg.generic {iterator_types = ["parallel"]} ins(%m : ${T}) outs(%n : ${T}) {`,
    '^bb0(%in: f32, %out: f32):',
    '  %s = arith.addf %in, %out : f32',
    '  linalg.yield %s : f32',
    '}',
    LOAD('y', 'n'),
  ],
  29: [ALLOC, FOR, `  ${VIEW('s', 'm', '%k')}`, `  ${STORE_VIEW('s')}`, '}', LOAD('y', 'm')],
  30: [ALLOC, 'scf.if %p {', `  ${STORE}`, '}', LOAD('x', 'm')],
  31: [ALLOC, 'scf.if %p {', `  ${STORE}`, '} else {', `  ${LOAD('x', 'm')}`, '}', LOAD('y', 'm')],
  32: [
    ALLOC,
    'scf.if %p {',
    `  ${STORE}`,
    '} else {',
    `  memref.store %w, %m[%j] : ${T}`,
    '}',
    LOAD('y', 'm'),
  ],
  33: [
    ALLOC,
    ALLOC_N,
    `%s = arith.select %p, %m, %n : ${T}`,
    `memref.store %v, %s[%i] : ${T}`,
    LOAD('x', 'm'),
  ],
  34: [ALLOC, `func.call @g(%m) : (${T}) -> ()`, LOAD('x', 'm')],
  35: [
    SUBSPAN('m', 1),
    `iree_codegen.store_to_buffer %t, %m : tensor<8xf32> into ${T}`,
    `%u = iree_codegen.load_from_buffer %m : ${T} -> tensor<8xf32>`,
  ],
  36: [SUBSPAN('a', 0), SUBSPAN('b', 0), `memref.store %v, %a[%i] : ${T}`, LOAD('x', 'b')],
  37: [`memref.store %v, %mw[%i] : ${T}`, LOAD('x', 'nw')],
  38: [
    ALLOC,
    'cf.cond_br %p, ^bb1, ^bb2',
    '^bb1:',
    STORE,
    'cf.br ^bb3',
    '^bb2:',
    `memref.store %w, %m[%j] : ${T}`,
    'cf.br ^bb3',
    '^bb3:',
    LOAD('x', 'm'),
  ],
};
// The last three are about what is shown of case 2, and the memory flow setting.
for (const same of [39, 40, 41]) CASES[same] = CASES[2]!;

const HEADER = `func.func @f(%mw: ${T}, %nw: ${T}, %t: tensor<8xf32>, %v: f32, %w: f32, %p: i1, %i: index, %j: index, %lb: index, %ub: index, %c0: index, %c1: index) {`;

export function caseGraph(number: number, memory = true): SsaGraph {
  return graphOf(CASES[number]!, memory);
}

export function graphOf(lines: readonly string[], memory = true): SsaGraph {
  return buildGraph([HEADER, ...lines, '}'].join('\n'), { memory });
}
