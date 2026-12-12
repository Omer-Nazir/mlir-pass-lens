import { describe, expect, it } from 'vitest';
import { fileDumps } from '../../src/core/dump/dumpRange';
import type { Scope } from '../../src/core/dump/header';
import { neighbourPass, relatedScopes } from '../../src/core/passes/neighbourPass';

const func = (symbol: string): Scope => ({ opName: 'func.func', symbol });

describe('neighbourPass', () => {
  it('relates a scope to itself, to what holds it and to what it holds, not to siblings', () => {
    expect(relatedScopes([func('a')], [func('a')])).toBe(true);
    expect(relatedScopes([], [func('a')])).toBe(true);
    expect(relatedScopes([func('a')], [])).toBe(true);
    expect(relatedScopes([func('a')], [func('b')])).toBe(false);
  });

  it('steps over skipped dumps and sibling scopes, both ways', () => {
    const steps = [
      { scopePath: [], skip: false },
      { scopePath: [func('a')], skip: false },
      { scopePath: [func('b')], skip: false },
      { scopePath: [func('a')], skip: true },
      { scopePath: [], skip: false },
    ];
    const at = (i: number) => steps[i]!;
    expect(neighbourPass(steps.length, at, 1, 1)).toBe(4);
    expect(neighbourPass(steps.length, at, 1, -1)).toBe(0);
    expect(neighbourPass(steps.length, at, 4, 1)).toBeUndefined();
    expect(neighbourPass(steps.length, at, 9, 1)).toBeUndefined();
  });
});

describe('fileDumps', () => {
  it('splits a file at its headers, with the IR before the first if any', () => {
    const lines = [
      'module {}',
      '// -----// IR Dump After CSE (cse) //----- //',
      'module {',
      '}',
      "// -----// IR Dump After Canonicalizer (canonicalize) ('func.func' operation: @f) //----- //",
      'func.func @f() {}',
    ];
    const dumps = fileDumps(lines);
    expect(dumps.map((d) => [d.start, d.end])).toEqual([
      [0, 0],
      [2, 3],
      [5, 5],
    ]);
    expect(dumps[2]!.header?.scope?.symbol).toBe('f');
    expect(fileDumps(lines.slice(1)).map((d) => d.start)).toEqual([1, 4]);
  });
});
