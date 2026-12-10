import { describe, expect, it } from 'vitest';
import { scanText, type Statement } from '../../src/core/ssa/statements';

const shape = (statements: Statement[]) =>
  statements.map((s) => `${s.kind}:${s.startLine}-${s.endLine}${s.opensRegion ? '{' : ''}`);

function scan(lines: string[]) {
  return scanText(lines.join('\n'));
}

describe('scanText', () => {
  it('splits ops, labels and closing braces', () => {
    const r = scan([
      'func.func @f(%a: f32) -> f32 {',
      '^bb0:',
      '  %0 = arith.addf %a, %a : f32',
      '  return %0 : f32',
      '}',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-0{', 'label:1-1', 'op:2-2', 'op:3-3', 'close:4-4']);
  });

  it('skips resource blobs without treating their contents as IR', () => {
    const r = scan([
      'module {',
      '}',
      '{-#',
      '  dialect_resources: {',
      '    builtin: {',
      '      blob: "0x04000000(((("',
      '    }',
      '  }',
      '#-}',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-0{', 'close:1-1']);
    expect(r.clean.slice(2).every((l) => l === '')).toBe(true);
  });

  it('ignores brackets and % inside strings, keeping columns', () => {
    const r = scan(['%0 = "foo.op"() {msg = "a ( { [ %x"} : () -> i32', '%1 = foo.bar %0 : i32']);
    expect(shape(r.statements)).toEqual(['op:0-0', 'op:1-1']);
    expect(r.clean[0]).toHaveLength(r.lines[0]!.length);
    expect(r.clean[0]).not.toContain('%x');
    expect(r.clean[0]).toContain('"foo.op"'.replace('foo.op', '      '));
  });

  it('handles escaped quotes in strings', () => {
    const r = scan(['%0 = foo.op {s = "say \\"(\\" now"} : i32', '%1 = foo.op %0 : i32']);
    expect(shape(r.statements)).toEqual(['op:0-0', 'op:1-1']);
  });

  it('never counts < and >, so -> and >= keep the balance', () => {
    const r = scan([
      '%0 = affine.apply affine_map<(d0) -> (d0 + 1)>(%i)',
      '%1 = arith.cmpi sge, %a, %b : index',
      '%2 = foo.op {p = affine_set<(d0) : (d0 >= 0)>} : () -> tensor<4xf32>',
      '%3 = foo.op : i1',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-0', 'op:1-1', 'op:2-2', 'op:3-3']);
  });

  it('counts brackets across the whole first line', () => {
    const r = scan(['%1 = foo.call(%a {k = 1}', '  foo.bar %b) : i32', '%2 = foo.op : i32']);
    expect(shape(r.statements)).toEqual(['op:0-1', 'op:2-2']);
  });

  it('continues a region-less op after a trailing comma or open bracket', () => {
    const r = scan([
      '%0:2 = util.assume.int %a[<umin = 0>, <umax = 9>],',
      '                       %b[<umin = 1>] : index, index',
      '%1 = foo.call(%a,',
      '  %b) : (i32, i32) -> i32',
      '%2 = foo.op : i32',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-1', 'op:2-3', 'op:4-4']);
  });

  it('continues wrapped operand lists, brace lists and region signatures', () => {
    const r = scan([
      '%20:2 = util.assume.int ',
      '    %4<umin = 0, umax = 0>, ',
      '    %5<umin = 1> : index, index',
      '%7:3 = stream.resource.pack slices({',
      '  [0, 1] = %c8192,',
      '  [1, 2] = %c64',
      '}) : index',
      '%9 = flow.dispatch.workgroups(%0) : (tensor<4xf32>) -> tensor<4xf32> =',
      '    (%arg7: !t) {',
      '  flow.return',
      '}',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-2', 'op:3-6', 'op:7-8{', 'op:9-9', 'close:10-10']);
  });

  it('tells a multi-line attribute dict from a region', () => {
    const r = scan([
      'util.func public @f() attributes {',
      '  iree.fixedpoint.iteration = 3 : index,',
      '  "quoted.key" = true',
      '} {',
      '  util.return',
      '}',
    ]);
    expect(shape(r.statements)).toEqual(['op:0-3{', 'op:4-4', 'close:5-5']);
  });

  it('handles multiple regions and generic-form regions', () => {
    const r = scan([
      'scf.if %c {',
      '  scf.yield',
      '} else {',
      '  scf.yield',
      '}',
      '%0 = "test.op"(%a) ({',
      '^bb0(%x: i32):',
      '  "test.yield"(%x) : (i32) -> ()',
      '}) : (i32) -> i32',
      '%r = linalg.generic {indexing_maps = [#map]} ins(%a : tensor<4xf32>)',
      '    outs(%b : tensor<4xf32>) {',
      '^bb0(%in: f32, %out: f32):',
      '  linalg.yield %in : f32',
      '} -> tensor<4xf32>',
    ]);
    expect(shape(r.statements)).toEqual([
      'op:0-0{',
      'op:1-1',
      'close:2-2{',
      'op:3-3',
      'close:4-4',
      'op:5-5{',
      'label:6-6',
      'op:7-7',
      'close:8-8',
      'op:9-10{',
      'label:11-11',
      'op:12-12',
      'close:13-13',
    ]);
  });

  it('records top-level aliases with the aliases they use, without #loc', () => {
    const r = scan([
      '#map = affine_map<(d0) -> (d0)>',
      '#enc = #iree.encoding<maps = [#map], "#notalias">',
      '!ty = tensor<4xf32, #enc>',
      '#loc = loc("x.mlir":1:1)',
      'module {',
      '}',
    ]);
    expect(r.aliases).toEqual([
      { name: '#map', startLine: 0, endLine: 0, uses: [] },
      { name: '#enc', startLine: 1, endLine: 1, uses: ['#iree.encoding', '#map'] },
      { name: '!ty', startLine: 2, endLine: 2, uses: ['#enc'] },
    ]);
    expect(shape(r.statements)).toEqual(['op:4-4{', 'close:5-5']);
  });

  it('keeps aliases whose names merely start with loc, and closes one-line blobs', () => {
    const r = scan(['#local_cfg = #x.cfg', '{-# dialect_resources: {} #-}', 'module {', '}']);
    expect(r.aliases.map((a) => a.name)).toEqual(['#local_cfg']);
    expect(shape(r.statements)).toEqual(['op:2-2{', 'close:3-3']);
  });

  it('ignores comments and trailing comments', () => {
    const r = scan(['// a comment (', '^bb1:  // pred: ^bb0 {', '  cf.br ^bb2']);
    expect(shape(r.statements)).toEqual(['label:1-1', 'op:2-2']);
  });

  it('never throws on unbalanced or truncated text', () => {
    expect(() =>
      scan(['module {', '  func.func @f() {', '    %0 = foo.op (', '}}}}']),
    ).not.toThrow();
    expect(scanText('').statements).toEqual([]);
  });
});
