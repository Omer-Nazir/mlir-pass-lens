import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  consumersOf,
  producersOf,
  type SsaGraph,
  type Value,
} from '../../src/core/ssa/graph';

const graphOf = (...lines: string[]) => buildGraph(lines.join('\n'));
const opAt = (g: SsaGraph, line: number) => g.structure.ops.find((o) => o.startLine === line)!;
const valueAt = (g: SsaGraph, line: number, name: string): Value =>
  g.namesByLine
    .get(line)!
    .find(
      (n) =>
        n.value.name === name || g.structure.scanned.lines[line]!.slice(n.start, n.end) === name,
    )!.value;

describe('buildGraph', () => {
  it('resolves %a#1 to that result only and bare %a to result 0', () => {
    const g = graphOf(
      '%a:2 = foo.two : i32, i32', // 0
      '%x = foo.use %a#1 : i32', // 1
      '%y = foo.use %a : i32', // 2
    );
    const [a0, a1] = g.info[0]!.results;
    expect([a0!.name, a1!.name]).toEqual(['%a#0', '%a#1']);
    expect(g.info[1]!.operands).toEqual([a1]);
    expect(g.info[2]!.operands).toEqual([a0]);
    expect(a1!.uses.map((u) => u.op.startLine)).toEqual([1]);
  });

  it('maps the cursor on a result group to its first result once', () => {
    const g = graphOf('%a:2 = foo.two : i32, i32');
    expect(g.namesByLine.get(0)!.map((n) => n.value.name)).toEqual(['%a#0']);
  });

  it('treats results listed one by one as results 0, 1, …', () => {
    const g = graphOf('%a, %b = foo.two : i32, i32', '%x = foo.use %b : i32');
    expect(g.info[0]!.results.map((v) => v.name)).toEqual(['%a', '%b']);
    expect(g.info[1]!.operands[0]!.def).toMatchObject({ kind: 'result', index: 1 });
  });

  it('resolves a use that appears before its definition', () => {
    const g = graphOf(
      'test.graph_region {', // 0
      '  %x = foo.use %later : i32', // 1
      '  %later = foo.make : i32', // 2
      '}',
    );
    expect(g.info[1]!.operands[0]).toBe(g.info[2]!.results[0]);
  });

  it('keeps the same names in sibling functions apart', () => {
    const g = graphOf(
      'func.func @f(%arg0: i32) {', // 0
      '  %0 = foo.op %arg0 : i32', // 1
      '  return',
      '}',
      'func.func @g(%arg0: i32) {', // 4
      '  %0 = foo.op %arg0 : i32', // 5
      '  return',
      '}',
    );
    const f0 = g.info[opAt(g, 1).id]!;
    const g0 = g.info[opAt(g, 5).id]!;
    expect(f0.operands[0]!.span.line).toBe(0);
    expect(g0.operands[0]!.span.line).toBe(4);
  });

  it('resolves a reused name inside a nested isolated op to its own definition', () => {
    const g = graphOf(
      '%0 = foo.outer : i32', // 0
      'foo.isolated {', // 1
      '  %0 = foo.inner : i32', // 2
      '  %1 = foo.use %0 : i32', // 3
      '}',
      '%2 = foo.use %0 : i32', // 5
    );
    expect(g.info[opAt(g, 3).id]!.operands[0]!.span.line).toBe(2);
    expect(g.info[opAt(g, 5).id]!.operands[0]!.span.line).toBe(0);
  });

  it('binds iter_args, shared_outs and ins/outs region arguments to operands', () => {
    const g = graphOf(
      '%r = scf.for %iv = %lb to %ub step %s iter_args(%acc = %init) -> (f32) {', // 0
      '  scf.yield %acc : f32',
      '}',
      '%g = linalg.generic ins(%a, %b : f32, f32) outs(%c : f32) {', // 3
      '^bb0(%in: f32, %in_0: f32, %out: f32):',
      '  linalg.yield %in : f32',
      '}',
    );
    const acc = valueAt(g, 0, '%acc');
    expect(acc.def).toMatchObject({ kind: 'argument', binding: { operand: 3, kind: 'binding' } });
    expect(valueAt(g, 0, '%iv').def).toMatchObject({ kind: 'argument', binding: undefined });
    const out = valueAt(g, 4, '%out');
    expect(out.def).toMatchObject({ binding: { operand: 2, kind: 'outs' } });
    expect(valueAt(g, 4, '%in_0').def).toMatchObject({ binding: { operand: 1, kind: 'ins' } });
  });

  it('binds region arguments declared after the operands to them, in order', () => {
    const g = graphOf(
      'func.func @f(%arg0: f32, %arg1: f32) -> f32 {', // 0
      '  %r = flow.dispatch.workgroups[%w](%arg0, %arg1) : (f32, f32) -> f32 =', // 1
      '      (%a: f32, %b: f32, %out: f32) {', // 2
      '    flow.return', // 3
      '  }',
      '  return %r : f32',
      '}',
    );
    const operands = g.info[opAt(g, 1).id]!.header.operands.map((s) => s.name);
    expect(operands).toEqual(['%w', '%arg0', '%arg1']);
    expect(valueAt(g, 2, '%a').def).toMatchObject({ binding: { operand: 1, kind: 'ins' } });
    expect(valueAt(g, 2, '%b').def).toMatchObject({ binding: { operand: 2, kind: 'ins' } });
    // The result's argument, and a signature that declares without using, stay boundaries.
    expect(valueAt(g, 2, '%out').def).toMatchObject({ binding: undefined });
    expect(valueAt(g, 0, '%arg0').def).toMatchObject({ binding: undefined });
  });

  it('gives no binding when region argument and operand counts differ', () => {
    const g = graphOf(
      '%g = linalg.generic ins(%a : f32) outs(%c : f32) {',
      '^bb0(%in: f32, %x: f32, %out: f32):',
      '  linalg.yield %in : f32',
      '}',
    );
    expect(valueAt(g, 1, '%in').def).toMatchObject({ binding: undefined });
  });

  it('attributes a capture to the owner op and records the use site', () => {
    const g = graphOf(
      '%scale = arith.constant 2.0 : f32', // 0
      '%g = linalg.generic ins(%a : f32) outs(%c : f32) {', // 1
      '^bb0(%in: f32, %out: f32):',
      '  %m = arith.mulf %in, %scale : f32', // 3
      '  linalg.yield %m : f32',
      '}',
      '%r = foo.use %g : f32', // 6
    );
    const scale = g.info[0]!.results[0]!;
    const generic = opAt(g, 1);
    expect(scale.uses).toEqual([
      expect.objectContaining({ op: generic, site: opAt(g, 3), captured: true }),
    ]);
    expect(producersOf(g, generic).map((p) => [p.value.name, p.captured])).toEqual([
      ['%scale', true],
    ]);
    expect(consumersOf(g, opAt(g, 0))).toEqual([generic]);
    expect(consumersOf(g, generic)).toEqual([opAt(g, 6)]);
  });

  it('reads arguments declared where a later region opens', () => {
    const g = graphOf(
      '%w = flow.dispatch.workgroups(%a) : (i32) -> i32 = (%arg7: i32) {', // 0
      '  flow.return',
      '} count(%arg2: index) -> (index) {', // 2
      '  %x = foo.count(%arg2) : index', // 3
      '  flow.return %x : index',
      '}',
    );
    expect(g.info[opAt(g, 3).id]!.operands[0]!.span.line).toBe(2);
  });

  it('does not read => as an induction variable binding', () => {
    const g = graphOf(
      '%7 = foo.make : i32',
      '%8 = stream.cmd.execute await(%7) => with(%7 as %a: i32) {',
      '}',
    );
    expect(g.info[1]!.operands[0]).toBe(g.info[0]!.results[0]);
  });

  it('ignores uses that resolve to nothing', () => {
    const g = graphOf('%x = foo.use %missing : i32');
    expect(g.info[0]!.operands).toEqual([undefined]);
  });
});
