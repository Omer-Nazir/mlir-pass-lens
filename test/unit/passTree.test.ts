import { describe, expect, it } from 'vitest';
import type { Dump } from '../../src/core/dump/dump';
import type { Scope } from '../../src/core/dump/header';
import { buildPassEntries } from '../../src/core/passes/passEntries';
import { assignPhases } from '../../src/core/phases/assignPhases';
import { compileProfile } from '../../src/core/phases/profile';
import {
  availableModes,
  buildPassTree,
  type PassNode,
  resolveMode,
} from '../../src/core/passes/passTree';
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

describe('buildPassTree by phase', () => {
  const profile = (() => {
    const r = compileProfile({
      name: 't',
      detect: '^t-',
      phases: ['a', 'b'],
      rules: [
        { match: '^t-a', phase: 'a' },
        { match: '^t-b', phase: 'b' },
      ],
      lookAhead: 1,
      restart: { earlyUntil: 'a', lateFrom: 'b', confirm: 1 },
    });
    if ('error' in r) throw new Error(r.error);
    return r.profile;
  })();

  it('groups by phase with start hidden when empty', () => {
    const dumps = makeDumps([
      { arg: 'cse' },
      { arg: 't-a' },
      { arg: 'x', content: 'content-1' },
      { arg: 't-b', scope: 'f' },
    ]);
    const entries = buildPassEntries(dumps);
    const phases = assignPhases(dumps, profile);
    expect(
      render(buildPassTree(entries, { mode: 'phase', showUnchanged: false, phases }).nodes),
    ).toEqual(['[start] 1/0', '  #1 cse', '[a] 2/1', '  #2 t-a', '[b] 1/0', '  #4 t-b']);
    expect(
      render(buildPassTree(entries, { mode: 'phase-scope', showUnchanged: false, phases }).nodes),
    ).toEqual([
      '[start] 1/0',
      '  [top level] 1/0',
      '    #1 cse',
      '[a] 2/1',
      '  [top level] 2/1',
      '    #2 t-a',
      '[b] 1/0',
      '  [func.func @f] 1/0',
      '    #4 t-b',
    ]);
  });

  it('uses phase-then-scope groups for auto when a profile applies', () => {
    const dumps = makeDumps([{ arg: 't-a', scope: 'f' }]);
    const phases = assignPhases(dumps, profile);
    const auto = buildPassTree(buildPassEntries(dumps), {
      mode: 'auto',
      showUnchanged: false,
      phases,
    });
    expect(render(auto.nodes)).toEqual(['[a] 1/0', '  [func.func @f] 1/0', '    #1 t-a']);
  });

  it('labels groups by run when the pipeline restarts', () => {
    const dumps = makeDumps([{ arg: 't-a' }, { arg: 't-b' }, { arg: 't-a' }]);
    const phases = assignPhases(dumps, profile);
    const tree = buildPassTree(buildPassEntries(dumps), {
      mode: 'phase',
      showUnchanged: false,
      phases,
    });
    expect(render(tree.nodes).filter((l) => l.startsWith('['))).toEqual([
      '[Run 1 › a] 1/0',
      '[Run 1 › b] 1/0',
      '[Run 2 › a] 1/0',
    ]);
  });
});

describe('grouping modes', () => {
  it('resolves auto and drops phase modes without a profile', () => {
    expect(resolveMode('auto', true)).toBe('phase-scope');
    expect(resolveMode('auto', false)).toBe('flat');
    expect(resolveMode('phase', false)).toBe('flat');
    expect(resolveMode('scope', false)).toBe('scope');
    expect(availableModes(false)).toEqual(['flat', 'scope']);
    expect(availableModes(true)).toEqual(['flat', 'scope', 'phase', 'phase-scope']);
  });
});
