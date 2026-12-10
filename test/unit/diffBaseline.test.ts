import { describe, expect, it } from 'vitest';
import type { Dump } from '../../src/core/dump/dump';
import type { Scope } from '../../src/core/dump/header';
import { findDiffBaseline } from '../../src/core/passes/diffBaseline';
import { buildPassEntries } from '../../src/core/passes/passEntries';
import { makeDumps } from './dumpBuilder';

const mod: Scope = { opName: 'builtin.module', symbol: undefined };
const fn: Scope = { opName: 'func.func', symbol: 'f' };

function withPaths(dumps: Dump[], paths: Scope[][]): Dump[] {
  dumps.forEach((d, i) => {
    d.scopePath = paths[i]!;
    d.scopeKey = paths[i]!.map((s) => `${s.opName}@${s.symbol}`).join('>');
  });
  return dumps;
}

describe('findDiffBaseline', () => {
  it('uses the previous After of the same scope', () => {
    const dumps = makeDumps([
      { arg: 'a', scope: 'f' },
      { arg: 'b', scope: 'f' },
    ]);
    const entries = buildPassEntries(dumps);
    expect(findDiffBaseline(entries[1]!, dumps)).toEqual({ kind: 'dump', dump: dumps[0] });
  });

  it('extracts from the nearest enclosing dump when the scope is new', () => {
    const dumps = withPaths(
      makeDumps([{ arg: 'a' }, { arg: 'b' }, { when: 'Before', arg: 'c' }, { arg: 'c' }]),
      [[mod], [mod], [mod, fn], [mod, fn]],
    );
    const entries = buildPassEntries(dumps);
    expect(findDiffBaseline(entries[2]!, dumps)).toEqual({
      kind: 'extract',
      dump: dumps[1],
      path: [fn],
    });
  });

  it('treats the top-level module of a single file as enclosing', () => {
    const dumps = withPaths(makeDumps([{ arg: 'a' }, { arg: 'b' }]), [[mod], [fn]]);
    const entries = buildPassEntries(dumps);
    expect(findDiffBaseline(entries[1]!, dumps)).toMatchObject({ kind: 'extract', path: [fn] });
  });

  it('finds nothing for unrelated or top-level scopes', () => {
    const g: Scope = { opName: 'func.func', symbol: 'g' };
    const dumps = withPaths(makeDumps([{ arg: 'a' }, { arg: 'b' }]), [
      [mod, g],
      [mod, fn],
    ]);
    const entries = buildPassEntries(dumps);
    expect(findDiffBaseline(entries[1]!, dumps)).toBeUndefined();
    const first = withPaths(makeDumps([{ arg: 'a' }]), [[]]);
    expect(findDiffBaseline(buildPassEntries(first)[0]!, first)).toBeUndefined();
  });
});
