import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeCode } from '../../src/core/graph/nodeCode';
import { argumentLabels } from '../../src/core/nav/argumentLabels';
import type { Node } from '../../src/core/nav/dataflow';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  '#id = affine_map<(d0) -> (d0)>', // 0
  '#unused = affine_map<(d0) -> (0)>', // 1
  '#attrs = {maps = [#id]}', // 2
  'func.func @f(%a: tensor<4xf32>) -> tensor<4xf32> {', // 3
  '    %0 = linalg.generic {indexing_maps = [#id, #id], extra = #attrs} ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {', // 4
  '    ^bb0(%in: f32, %out: f32):', // 5
  '      linalg.yield %in : f32 loc(#loc3)', // 6
  '    } -> tensor<4xf32>', // 7
  '  return %0 : tensor<4xf32>', // 8
  '}', // 9
];
const graph = buildGraph(TEXT.join('\n'));
const opAt = (line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});

describe('nodeCode', () => {
  it('gives the op as written, body included, without locations or shared indentation', () => {
    const code = nodeCode(graph, 'op', opAt(4));
    expect(code.code.split('\n')).toEqual([
      '%0 = linalg.generic {indexing_maps = [#id, #id], extra = #attrs} ins(%a : tensor<4xf32>) outs(%a : tensor<4xf32>) {',
      '^bb0(%in: f32, %out: f32):',
      '  linalg.yield %in : f32',
      '} -> tensor<4xf32>',
    ]);
    expect(code.omitted).toBe(0);
  });

  it('adds the definitions of the aliases it names, and of the aliases those name', () => {
    expect(nodeCode(graph, 'op', opAt(4)).aliases.split('\n')).toEqual([
      '#id = affine_map<(d0) -> (d0)>',
      '#attrs = {maps = [#id]}',
    ]);
    expect(nodeCode(graph, 'op', opAt(8)).aliases).toBe('');
  });

  it('stops at the line limit and says how many lines are left out', () => {
    const code = nodeCode(graph, 'op', opAt(4), 2);
    expect(code.code.split('\n')).toHaveLength(2);
    expect(code.omitted).toBe(2);
  });

  it('gives the line declaring an argument', () => {
    const value = [...graph.blockArguments.values()].flat().find((v) => v.name === '%in')!;
    expect(nodeCode(graph, 'arg', { kind: 'argument', value }).code).toBe(
      '^bb0(%in: f32, %out: f32):',
    );
  });
});

describe('the hints of nodeCode', () => {
  /** The code of the op starting with `op`, its hints written in as `«← %x»`. */
  const hinted = (text: string, op: string, limit?: number): string[] => {
    const built = buildGraph(text);
    const found = built.structure.ops.find((o) =>
      built.structure.scanned.lines[o.startLine]!.trimStart().startsWith(op),
    )!;
    const { code, hints } = nodeCode(built, 'op', { kind: 'op', op: found }, limit);
    const lines = code.split('\n');
    for (const h of [...hints].reverse())
      lines[h.line] =
        `${lines[h.line]!.slice(0, h.column)}«${h.text}»${lines[h.line]!.slice(h.column)}`;
    return lines;
  };
  const generic = readFileSync(join(__dirname, '../fixtures/nav/generic.mlir'), 'utf8');
  const LABEL = '^bb0(%in: f32«← %x», %out: f32«← %b (out)»):';

  it('are after each argument, where the navigation view has them', () => {
    expect(hinted(generic, '%y')[1]).toBe(LABEL);
    expect(argumentLabels(buildGraph(generic)).map((l) => l.text)).toEqual(['← %x', '← %b (out)']);
  });

  it('are none for an op without region arguments, or with its body left out', () => {
    expect(hinted(generic, '%x')).toEqual(['%x = arith.negf %a : f32']);
    expect(hinted(generic, '%y', 1).join()).not.toContain('«');
    expect(hinted(generic, '%y', 2)[1]).toBe(LABEL);
  });

  it('are in the code of the argument itself', () => {
    const built = buildGraph(generic);
    const value = [...built.blockArguments.values()].flat().find((v) => v.name === '%out')!;
    expect(nodeCode(built, 'arg', { kind: 'argument', value }).hints).toEqual([
      { line: 0, column: LABEL.indexOf('«'), text: '← %x' },
      { line: 0, column: '^bb0(%in: f32, %out: f32'.length, text: '← %b (out)' },
    ]);
  });

  it('keep their places when locations and shared indentation go', () => {
    const located = generic
      .replace('%in: f32', '%in: f32 loc("a.mlir":1:2)')
      .replace('%out: f32', '%out: f32 loc(#loc3)')
      .replace(/^/gm, '      ');
    expect(hinted(located, '%y')[1]).toBe(LABEL);
  });

  it('cover every op in the code, whatever comes before it in the dump', () => {
    const text = [
      'func.func @f(%a: f32, %b: f32, %n: index) {',
      '  %p = linalg.generic ins(%a : f32) outs(%b : f32) {',
      '  ^bb0(%in: f32, %out: f32):',
      '    linalg.yield %in : f32',
      '  } -> f32',
      '  scf.for %i = %n to %n step %n {',
      '    %q = linalg.generic ins(%p : f32) outs(%a : f32) {',
      '    ^bb0(%in: f32, %out: f32):',
      '      linalg.yield %in : f32',
      '    } -> f32',
      '    %r = linalg.generic ins(%q : f32) outs(%b : f32) {',
      '    ^bb0(%in: f32, %out: f32):',
      '      linalg.yield %in : f32',
      '    } -> f32',
      '  }',
      '  return',
      '}',
    ].join('\n');
    expect(hinted(text, 'scf.for').filter((l) => l.includes('«'))).toEqual([
      '  ^bb0(%in: f32«← %p», %out: f32«← %a (out)»):',
      '  ^bb0(%in: f32«← %q», %out: f32«← %b (out)»):',
    ]);
  });
});
