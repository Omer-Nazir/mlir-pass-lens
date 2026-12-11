import { describe, expect, it } from 'vitest';
import { scopePathKey } from '../../src/core/dump/dump';
import type { Scope } from '../../src/core/dump/header';
import { loadDumpFile } from '../../src/core/dump/loadSource';
import { holdsNestedOp, printedOp } from '../../src/core/dump/printedOps';
import { inferScopePaths } from '../../src/core/dump/scopeInference';
import { FIXTURES, fixtureBytes } from './fixture';
import { join } from 'node:path';

const mod: Scope = { opName: 'builtin.module', symbol: undefined };
const op = (opName: string, symbol?: string): Scope => ({ opName, symbol });
const keys = (paths: Scope[][]): string[] => paths.map(scopePathKey);

describe('inferScopePaths', () => {
  it('nests ops under the container pass that prints after them', () => {
    const exe = op('hal.executable', 'e');
    const variant = op('hal.executable.variant', 'v');
    const fn = op('func.func', 'k');
    // Each dump holds the op printed just before it.
    const holds: Record<number, string[]> = {
      1: ['func.func'],
      2: ['builtin.module'],
      3: ['hal.executable.variant'],
      4: ['hal.executable'],
    };
    const paths = inferScopePaths({
      targets: [fn, mod, variant, exe, mod],
      contains: (i, s) => holds[i]?.includes(s.opName) ?? false,
    });
    expect(keys(paths)).toEqual([
      'builtin.module > hal.executable @e > hal.executable.variant @v > builtin.module > func.func @k',
      'builtin.module > hal.executable @e > hal.executable.variant @v > builtin.module',
      'builtin.module > hal.executable @e > hal.executable.variant @v',
      'builtin.module > hal.executable @e',
      'builtin.module',
    ]);
  });

  it('puts siblings of different kinds side by side under the op that holds them', () => {
    const paths = inferScopePaths({
      targets: [mod, op('util.initializer'), op('util.func', 'f'), op('util.func', 'g'), mod],
      contains: (i) => i === 0 || i === 4,
    });
    expect(keys(paths)).toEqual([
      'builtin.module',
      'builtin.module > util.initializer',
      'builtin.module > util.func @f',
      'builtin.module > util.func @g',
      'builtin.module',
    ]);
  });

  it('never throws without targets', () => {
    expect(inferScopePaths({ targets: [undefined], contains: () => false })).toEqual([[mod]]);
  });
});

describe('printed ops', () => {
  const bytes = new TextEncoder().encode(
    '#a = affine_map<() -> ()>\nmodule attributes {x = #h<@dev>} {\n  builtin.module {\n  }\n  func.func private @k() {\n  }\n}\n',
  );
  const body = [{ start: 0, end: bytes.length, firstLine: 0 }];

  it('reads the printed op and its own symbol, not one in its attributes', () => {
    expect(printedOp(bytes, body)).toEqual(mod);
  });

  it('finds nested ops by name and symbol, short or full', () => {
    expect(holdsNestedOp(bytes, body, mod)).toBe(true);
    expect(holdsNestedOp(bytes, body, op('func.func', 'k'))).toBe(true);
    expect(holdsNestedOp(bytes, body, op('func.func', 'other'))).toBe(false);
    expect(holdsNestedOp(bytes, body, op('func'))).toBe(false);
  });
});

describe('loading a single file without scopes', () => {
  it('rebuilds scope paths from the printed ops', async () => {
    expect(fixtureBytes('single/unscoped-nested.mlir').length).toBeGreaterThan(0);
    const source = await loadDumpFile(join(FIXTURES, 'single/unscoped-nested.mlir'));
    expect(source.dumps.map((d) => d.scopeKey)).toEqual([
      'builtin.module > hal.executable @e > hal.executable.variant @v > builtin.module > func.func @k',
      'builtin.module > hal.executable @e > hal.executable.variant @v > builtin.module',
      'builtin.module > hal.executable @e > hal.executable.variant @v',
      'builtin.module > hal.executable @e',
      'builtin.module',
      'builtin.module > util.func @main',
    ]);
    expect(source.dumps[0]!.header.scope).toEqual(op('func.func', 'k'));
  });
});
