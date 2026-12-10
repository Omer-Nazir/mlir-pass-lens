import { describe, expect, it } from 'vitest';
import { parseStructure } from '../../src/core/ssa/structure';

const TEXT = [
  'module {', // 0
  '  func.func @f(%a: f32) -> f32 {', // 1
  '    %0 = arith.addf %a, %a : f32', // 2
  '    %1 = "test.generic"(%0) : (f32) -> f32', // 3
  '    %2 = mydialect.frobnicate %1 weirdly {x = 1} : f32', // 4
  '    cf.br ^bb1', // 5
  '  ^bb1:', // 6
  '    return %2 : f32', // 7
  '  }', // 8
  '}', // 9
].join('\n');

describe('parseStructure', () => {
  const ir = parseStructure(TEXT);

  it('recognises ops by structure, including unknown custom ops', () => {
    expect(ir.ops.map((o) => o.name)).toEqual([
      'builtin.module',
      'func.func',
      'arith.addf',
      'test.generic',
      'mydialect.frobnicate',
      'cf.br',
      'func.return',
    ]);
  });

  it('names an unprefixed op with the enclosing dialect', () => {
    expect(ir.ops[6]!.name).toBe('func.return');
  });

  it('builds regions and blocks with line spans', () => {
    const func = ir.ops[1]!;
    expect([func.startLine, func.headerEndLine, func.endLine]).toEqual([1, 1, 8]);
    expect(func.regions).toHaveLength(1);
    const blocks = func.regions[0]!.blocks;
    expect(blocks.map((b) => [b.labelLine, b.ops.map((o) => o.name)])).toEqual([
      [undefined, ['arith.addf', 'test.generic', 'mydialect.frobnicate', 'cf.br']],
      [6, ['func.return']],
    ]);
    expect(ir.ops[0]!.endLine).toBe(9);
    expect(ir.root.blocks[0]!.ops.map((o) => o.name)).toEqual(['builtin.module']);
    expect(blocks[1]!.ops[0]!.block.region.owner).toBe(func);
  });

  it('gives an op with several regions one region per `}`-separated body', () => {
    const r = parseStructure(
      ['scf.if %c {', '  scf.yield', '} else {', '  scf.yield', '}'].join('\n'),
    );
    expect(r.ops[0]!.regions).toHaveLength(2);
    expect(r.ops[0]!.endLine).toBe(4);
    expect(r.ops.map((o) => o.name)).toEqual(['scf.if', 'scf.yield', 'scf.yield']);
  });

  it('names the entry block by its label when it comes first', () => {
    const r = parseStructure(['func.func @g() {', '^bb0:', '  return', '}'].join('\n'));
    expect(r.ops[0]!.regions[0]!.blocks.map((b) => b.labelLine)).toEqual([1]);
  });

  it('tolerates truncated and stray-brace text', () => {
    const r = parseStructure(['}', 'func.func @g() {', '  %0 = foo.op : i32'].join('\n'));
    expect(r.ops.map((o) => [o.name, o.endLine])).toEqual([
      ['func.func', 2],
      ['foo.op', 2],
    ]);
  });
});
