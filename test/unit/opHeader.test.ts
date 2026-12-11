import { describe, expect, it } from 'vitest';
import { insOutsBindings, parseLabel, parseOpHeader } from '../../src/core/ssa/opHeader';

const header = (...lines: string[]) => parseOpHeader(lines, 0, lines.length - 1);
const names = <T extends { name: string }>(xs: T[]) => xs.map((x) => x.name);

describe('parseOpHeader', () => {
  it('reads result lists and result groups', () => {
    expect(header('%a:2 = foo.op %x : i32').results).toMatchObject([
      { name: '%a', count: 2, line: 0, start: 0, end: 2 },
    ]);
    expect(
      header('  %a, %b = foo.op : i32').results.map((r) => [r.name, r.count, r.start]),
    ).toEqual([
      ['%a', 1, 2],
      ['%b', 1, 6],
    ]);
  });

  it('reads operand slots with their groups and positions', () => {
    const h = header(
      '%r = linalg.generic {maps = [#m]} ins(%3, %5#1 : tensor<4xf32>, tensor<4xf32>) outs(%4 : tensor<4xf32>) {',
    );
    expect(h.operands.map((o) => [o.name, o.group])).toEqual([
      ['%3', 'ins'],
      ['%5#1', 'ins'],
      ['%4', 'outs'],
    ]);
    const line = '%r = linalg.generic {maps = [#m]} ins(%3, %5#1';
    expect(h.operands[1]!.start).toBe(line.indexOf('%5#1'));
    expect(header('%0 = arith.addf %a, %b : f32').operands.map((o) => [o.name, o.group])).toEqual([
      ['%a', 'plain'],
      ['%b', 'plain'],
    ]);
  });

  it('reads typed declarations in signatures across lines', () => {
    const h = header(
      'func.func @f(%arg0: tensor<4x8xf32, #enc>,',
      '    %arg1: memref<?xf32, strided<[1]>>) -> f32 {',
    );
    expect(h.declarations.map((d) => [d.name, d.kind, d.line])).toEqual([
      ['%arg0', 'typed', 0],
      ['%arg1', 'typed', 1],
    ]);
    expect(h.operands).toEqual([]);
  });

  it('reads induction variables and bindings', () => {
    const h = header('%r = scf.for %iv = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {');
    expect(h.declarations.map((d) => [d.name, d.kind, d.group])).toEqual([
      ['%iv', 'induction', undefined],
      ['%acc', 'binding', 'iter_args'],
    ]);
    expect(names(h.operands)).toEqual(['%lb', '%ub', '%s', '%init']);
    expect(h.operands[h.declarations[1]!.boundOperand!]!.name).toBe('%init');

    const forall = header(
      '%r = scf.forall (%i, %j) in (%c4, %c8) shared_outs(%o = %x) -> (tensor<4xf32>) {',
    );
    expect(forall.declarations.map((d) => [d.name, d.kind, d.group])).toEqual([
      ['%i', 'induction', undefined],
      ['%j', 'induction', undefined],
      ['%o', 'binding', 'shared_outs'],
    ]);
    expect(names(forall.operands)).toEqual(['%c4', '%c8', '%x']);
  });

  it('declares affine.for induction variables with constant bounds', () => {
    expect(header('affine.for %i = 0 to 128 {').declarations.map((d) => [d.name, d.kind])).toEqual([
      ['%i', 'induction'],
    ]);
  });

  it('keeps generic operand lists as uses', () => {
    const h = header('%0 = "test.op"(%a, %b) ({', '');
    expect(names(h.operands)).toEqual(['%a', '%b']);
    expect(h.declarations).toEqual([]);
  });
});

describe('parseLabel', () => {
  it('reads block arguments, including types with commas', () => {
    const decls = parseLabel(
      ['^bb0(%in: tensor<4x8xf32, #enc>, %out: memref<?xf32, strided<[1]>>):'],
      0,
      0,
    );
    expect(decls.map((d) => [d.name, d.kind, d.start])).toEqual([
      ['%in', 'typed', 5],
      ['%out', 'typed', 33],
    ]);
  });
});

describe('insOutsBindings', () => {
  it('maps region arguments to ins then outs operands', () => {
    const h = header('%r = linalg.generic ins(%3, %5 : f32, f32) outs(%4 : f32) {');
    expect(insOutsBindings(h, 3)).toEqual([
      { operand: 0, kind: 'ins' },
      { operand: 1, kind: 'ins' },
      { operand: 2, kind: 'outs' },
    ]);
  });

  it('gives no mapping when the counts differ or there are no ins/outs', () => {
    const h = header('%r = linalg.generic ins(%3 : f32) outs(%4 : f32) {');
    expect(insOutsBindings(h, 3)).toBeUndefined();
    expect(
      insOutsBindings(header('%r = scf.for %i = %a to %b step %c iter_args(%x = %y) -> f32 {'), 2),
    ).toBeUndefined();
  });
});
