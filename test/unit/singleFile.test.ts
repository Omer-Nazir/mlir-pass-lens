import { describe, expect, it } from 'vitest';
import { indexSingleFile } from '../../src/core/dump/singleFile';
import { runSteps } from '../../src/core/steps';
import type { TextRange } from '../../src/core/dump/textRange';
import { fixtureBytes } from './fixture';

function decodeRanges(bytes: Uint8Array, ranges: readonly TextRange[]): string {
  return ranges.map((r) => Buffer.from(bytes.subarray(r.start, r.end)).toString('utf8')).join('');
}

function load(name: string) {
  const bytes = fixtureBytes(`single/${name}`);
  const index = runSteps(indexSingleFile(bytes));
  return {
    index,
    bodies: index.dumps.map((d) => decodeRanges(bytes, d.body)),
    log: decodeRanges(bytes, index.log),
  };
}

describe('indexSingleFile', () => {
  it('splits dumps at headers and sets diagnostics and timing aside', () => {
    const { index, bodies, log } = load('mixed-log.mlir');
    expect(index.dumps.map((d) => d.header?.passArg)).toEqual(['cse', 'canonicalize']);
    expect(index.dumps.map((d) => d.headerLine)).toEqual([0, 14]);
    expect(bodies[0]).toBe(
      [
        '#map = affine_map<(d0) -> (d0)>',
        'module {',
        '  func.func @main(%arg0: tensor<4xf32>) -> tensor<4xf32> {',
        '    return %arg0 : tensor<4xf32>',
        '  }',
        '}',
        '',
        '',
      ].join('\n'),
    );
    expect(bodies[1]).toMatch(/^module \{\n[\s\S]*\n\}\n\n$/);
    expect(log).toContain('input.mlir:3:5: warning: something odd here');
    expect(log).toContain('    an indented second line');
    expect(log).toContain('       ^');
    expect(log).toContain('input.mlir:1:1: note: called from');
    expect(log).toContain('some stray stdout text');
    expect(log).toContain('Execution time report');
    expect(log).toContain('    0.0100 (100.0%)  Total');
    expect(bodies.join('')).not.toContain('warning');
    expect(bodies.join('')).not.toContain('Total');
  });

  it('keeps IR before the first header as entry 0', () => {
    const { index, bodies, log } = load('preamble-ir.mlir');
    expect(index.dumps).toHaveLength(2);
    expect(index.dumps[0]!.header).toBeUndefined();
    expect(bodies[0]).toContain('func.func @main(%arg0: !t)');
    expect(index.dumps[1]!.header?.scope).toEqual({ opName: 'func.func', symbol: 'main' });
    expect(log).toBe('');
  });

  it('puts a non-IR preamble in the log', () => {
    const { index, log } = load('preamble-text.mlir');
    expect(index.dumps).toHaveLength(1);
    expect(log).toBe('Compiling model...\n  with some options\n');
  });

  it('keeps resource blobs in the dump and degrades bad headers', () => {
    const { index, bodies, log } = load('blob-and-unknown.mlir');
    expect(bodies[0]).toContain('blob: "0x0400000001020304"');
    expect(bodies[0]).toContain('#-}');
    expect(log).toBe('trailing junk after blob\n');
    expect(index.dumps[1]!.header?.passName).toBe('Unknown pass');
    expect(index.dumps[1]!.headerLine).toBe(12);
  });

  it('keeps column-0 block labels in the dump', () => {
    const { bodies, log } = load('cfg-labels.mlir');
    expect(bodies[0]).toContain('^bb1:  // pred: ^bb0\n  return\n}');
    expect(log).toBe('');
  });

  it('keeps a column-0 closing bracket of a wrapped attribute in the dump', () => {
    const { bodies, log } = load('column0-closer.mlir');
    expect(bodies[0]).toContain('tensor<2xi32>,\n]>\n  util.return\n}');
    expect(log).toBe('warning: a stray note\n]> after log text\n');
  });

  it('handles CRLF line endings', () => {
    const { index, bodies, log } = load('crlf.mlir');
    expect(index.dumps[0]!.header?.passArg).toBe('cse');
    expect(bodies[0]).toBe('module {\r\n}\r\n');
    expect(log).toBe('note: crlf log\r\n');
  });

  it('never throws on arbitrary bytes', () => {
    const junk = new Uint8Array(4096).map((_, i) => (i * 7919) % 256);
    expect(() => runSteps(indexSingleFile(junk))).not.toThrow();
    expect(runSteps(indexSingleFile(new Uint8Array())).dumps).toEqual([]);
  });

  it('reports interleaving only when sibling scopes alternate', () => {
    expect(load('interleaved.mlir').index.interleaved).toBe(true);
    expect(load('sequential.mlir').index.interleaved).toBe(false);
    expect(load('mixed-log.mlir').index.interleaved).toBe(false);
  });
});
