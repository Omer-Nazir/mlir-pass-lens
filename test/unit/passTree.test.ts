import { describe, expect, it } from 'vitest';
import type { Dump } from '../../src/core/dump/dump';
import type { Scope } from '../../src/core/dump/header';
import { buildPassEntries } from '../../src/core/passes/passEntries';
import { buildPassTree, type PassNode } from '../../src/core/passes/passTree';
import { makeDumps } from './dumpBuilder';

function render(nodes: readonly PassNode[], indent = ''): string[] {
  return nodes.flatMap((n) =>
    n.kind === 'entry'
      ? [`${indent}#${n.entry.order} ${n.entry.primary.header.passArg}${n.dimmed ? ' (dim)' : ''}`]
      : [
          `${indent}[${n.label}] ${n.passCount}/${n.hiddenCount}`,
          ...render(n.children, indent + '  '),
        ],
  );
}

const mod: Scope = { opName: 'builtin.module', symbol: undefined };
const fn = (s: string): Scope => ({ opName: 'func.func', symbol: s });

function withPaths(dumps: Dump[], paths: Scope[][]): Dump[] {
  dumps.forEach((d, i) => {
    d.scopePath = paths[i]!;
    d.scopeKey = paths[i]!.map((s) => `${s.opName}@${s.symbol}`).join('>');
  });
  return dumps;
}

describe('buildPassTree', () => {
  const dumps = withPaths(
    makeDumps([
      { arg: 'a', content: 'x' },
      { arg: 'b', content: 'x' },
      { arg: 'c', content: 'y' },
      { arg: 'd', content: 'z' },
      { arg: 'adaptor', content: 'w', container: true },
      { arg: 'e', content: 'v' },
    ]),
    [[mod], [mod], [mod, fn('f')], [mod, fn('g')], [mod], [mod]],
  );
  const entries = buildPassEntries(dumps);

  it('lists passes in execution order, hiding unchanged passes and containers', () => {
    const tree = buildPassTree(entries, { mode: 'flat', showUnchanged: false });
    expect(render(tree.nodes)).toEqual(['#1 a', '#3 c', '#4 d', '#6 e']);
    expect(tree.hiddenCount).toBe(2);
  });

  it('shows hidden passes dimmed on request', () => {
    const tree = buildPassTree(entries, { mode: 'flat', showUnchanged: true });
    expect(render(tree.nodes)).toEqual([
      '#1 a',
      '#2 b (dim)',
      '#3 c',
      '#4 d',
      '#5 adaptor (dim)',
      '#6 e',
    ]);
    expect(tree.hiddenCount).toBe(0);
  });

  it('nests scope groups, interleaved in execution order, with counts', () => {
    const tree = buildPassTree(entries, { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '[builtin.module] 5/2',
      '  #1 a',
      '  [func.func @f] 1/0',
      '    #3 c',
      '  [func.func @g] 1/0',
      '    #4 d',
      '  #6 e',
    ]);
  });

  it('groups top-level dumps of single files', () => {
    const single = makeDumps([{ arg: 'a' }, { arg: 'b', scope: 'f' }, { arg: 'c' }]);
    const tree = buildPassTree(buildPassEntries(single), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '[top level] 2/0',
      '  #1 a',
      '  #3 c',
      '[func.func @f] 1/0',
      '  #2 b',
    ]);
  });

  it('drops groups with nothing visible', () => {
    const single = makeDumps([
      { arg: 'a', content: 'x' },
      { arg: 'b', scope: 'f', content: 'x' },
      { arg: 'c', scope: 'f', content: 'x' },
    ]);
    const tree = buildPassTree(buildPassEntries(single), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '[top level] 1/0',
      '  #1 a',
      '[func.func @f] 2/1',
      '  #2 b',
    ]);
  });
});
