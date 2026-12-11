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
    // The hidden container is not a pass, so only the unchanged pass counts.
    expect(tree.hiddenCount).toBe(1);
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

  it('keeps execution order and groups a run of nested passes by op', () => {
    const tree = buildPassTree(entries, { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '#1 a',
      '[func.func] 2/0',
      '  [func.func @f] 1/0',
      '    #3 c',
      '  [func.func @g] 1/0',
      '    #4 d',
      '#6 e',
    ]);
  });

  it('splits runs at passes on the outer op, so nested pipelines read as they ran', () => {
    const single = makeDumps([
      { arg: 'p1', scope: 'f' },
      { arg: 'p1', scope: 'g' },
      { arg: 'outer' },
      { arg: 'p2', scope: 'f' },
    ]);
    const tree = buildPassTree(buildPassEntries(single), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '[func.func] 2/0',
      '  [func.func @f] 1/0',
      '    #1 p1',
      '  [func.func @g] 1/0',
      '    #2 p1',
      '#3 outer',
      '[func.func @f] 1/0',
      '  #4 p2',
    ]);
  });

  it('lets hidden outer passes sit inside a run without splitting it', () => {
    const single = makeDumps([
      { arg: 'a', content: 'x' },
      { arg: 'p1', scope: 'f' },
      { arg: 'b', content: 'x' },
      { arg: 'p2', scope: 'f' },
    ]);
    const tree = buildPassTree(buildPassEntries(single), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual(['#1 a', '[func.func @f] 2/0', '  #2 p1', '  #4 p2']);
  });

  it('nests runs inside the ops that hold them', () => {
    const exe: Scope = { opName: 'hal.executable', symbol: 'e' };
    const variant: Scope = { opName: 'hal.executable.variant', symbol: 'v' };
    const nested = withPaths(
      makeDumps([{ arg: 'v1' }, { arg: 'e1' }, { arg: 'v2' }, { arg: 'e2' }, { arg: 'm' }]),
      [[mod, exe, variant], [mod, exe], [mod, exe, variant], [mod, exe], [mod]],
    );
    const tree = buildPassTree(buildPassEntries(nested), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual([
      '[hal.executable @e] 4/0',
      '  [hal.executable.variant @v] 1/0',
      '    #1 v1',
      '  #2 e1',
      '  [hal.executable.variant @v] 1/0',
      '    #3 v2',
      '  #4 e2',
      '#5 m',
    ]);
  });

  it('drops groups with nothing visible', () => {
    const single = makeDumps([
      { arg: 'a', content: 'x' },
      { arg: 'b', scope: 'f', content: 'y' },
      { arg: 'c', content: 'z' },
      { arg: 'd', scope: 'f', content: 'y' },
    ]);
    const tree = buildPassTree(buildPassEntries(single), { mode: 'scope', showUnchanged: false });
    expect(render(tree.nodes)).toEqual(['#1 a', '[func.func @f] 1/0', '  #2 b', '#3 c']);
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
      '  #1 cse',
      '[a] 2/1',
      '  #2 t-a',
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
    expect(resolveMode('auto', false)).toBe('scope');
    expect(resolveMode('phase', false)).toBe('flat');
    expect(resolveMode('scope', false)).toBe('scope');
    expect(availableModes(false)).toEqual(['flat', 'scope']);
    expect(availableModes(true)).toEqual(['flat', 'scope', 'phase', 'phase-scope']);
  });
});
