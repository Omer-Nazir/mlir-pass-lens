import { describe, expect, it } from 'vitest';
import type { Dump } from '../../src/core/dump/dump';
import { assignPhases, START_PHASE } from '../../src/core/phases/assignPhases';
import { IREE_PROFILE } from '../../src/core/phases/ireeProfile';
import {
  compileProfile,
  type PhaseProfile,
  type PhaseProfileSpec,
  selectProfile,
} from '../../src/core/phases/profile';
import { makeDumps } from './dumpBuilder';

function compile(spec: unknown): PhaseProfile {
  const result = compileProfile(spec);
  if ('error' in result) throw new Error(result.error);
  return result.profile;
}

const TEST_SPEC: PhaseProfileSpec = {
  name: 'test',
  detect: '^t-',
  phases: ['a', 'b', 'c', 'd'],
  rules: [
    { match: '^t-a', phase: 'a' },
    { match: '^t-b', phase: 'b' },
    { match: '^t-c', phase: 'c' },
    { match: '^t-d', phase: 'd' },
  ],
  lookAhead: 1,
};

function phasesOf(args: string[], spec: Partial<PhaseProfileSpec> = {}): string[] {
  const dumps = makeDumps(args.map((arg) => ({ arg })));
  const assignment = assignPhases(dumps, compile({ ...TEST_SPEC, ...spec }));
  return dumps.map((d) => {
    const p = assignment.byDump[d.index]!;
    return assignment.runCount > 1 ? `${p.run}:${p.phase}` : p.phase;
  });
}

function treeDumps(paths: [string, number[]][]): Dump[] {
  return makeDumps(paths.map(([arg, numberPath]) => ({ arg, numberPath })));
}

describe('compileProfile', () => {
  it('compiles the built-in IREE profile', () => {
    expect(compile(IREE_PROFILE).phases).toHaveLength(12);
  });
  it('reports bad profiles instead of throwing', () => {
    expect(compileProfile(null)).toEqual({ error: 'a profile must be an object' });
    expect(compileProfile({ ...TEST_SPEC, detect: '(' })).toHaveProperty('error');
    expect(compileProfile({ ...TEST_SPEC, rules: [{ match: 'x', phase: 'zz' }] })).toHaveProperty(
      'error',
    );
    expect(compileProfile({ ...TEST_SPEC, lookAhead: 0 })).toHaveProperty('error');
  });
});

describe('selectProfile', () => {
  const iree = compile(IREE_PROFILE);
  it('applies a profile when any pass argument matches detect', () => {
    expect(selectProfile([], [iree], ['cse', 'iree-abi-wrap'])?.name).toBe('IREE');
    expect(selectProfile([], [iree], ['cse', 'canonicalize'])).toBeUndefined();
  });
  it('lets a user profile with the same name replace the built-in one', () => {
    const mine = compile({ ...TEST_SPEC, name: 'IREE', detect: '^nothing$' });
    expect(selectProfile([mine], [iree], ['iree-abi-wrap'])).toBeUndefined();
    const other = compile({ ...TEST_SPEC, name: 'mine', detect: '^iree-' });
    expect(selectProfile([other], [iree], ['iree-abi-wrap'])?.name).toBe('mine');
  });
});

describe('assignPhases', () => {
  it('uses the first matching rule, in list order', () => {
    const rules = [
      { match: 'x$', phase: 'c' },
      { match: '^t-a', phase: 'a' },
    ];
    expect(phasesOf(['t-a', 't-ax'], { rules })).toEqual(['a', 'c']);
  });

  it('keeps dumps before the first accepted phase in start', () => {
    expect(phasesOf(['cse', 't-a', 'cse'])).toEqual([START_PHASE, 'a', 'a']);
  });

  it('lets unmatched passes inherit the current phase', () => {
    expect(phasesOf(['t-a', 'canonicalize', 't-b', 'cse'])).toEqual(['a', 'a', 'b', 'b']);
  });

  it('only moves forward', () => {
    expect(phasesOf(['t-a', 't-c', 't-b', 'x', 't-d'])).toEqual(['a', 'c', 'c', 'c', 'd']);
  });

  it('holds back an early jump that look-ahead contradicts', () => {
    const args = ['t-b', 't-c-early', 't-b', 't-b', 't-c', 't-c'];
    expect(phasesOf(args, { lookAhead: 3 })).toEqual(['b', 'b', 'b', 'b', 'c', 'c']);
    expect(phasesOf(args, { lookAhead: 1 })).toEqual(['b', 'c', 'c', 'c', 'c', 'c']);
    const dumps = makeDumps(args.map((arg) => ({ arg })));
    const reason = assignPhases(dumps, compile({ ...TEST_SPEC, lookAhead: 3 })).byDump[1]!.reason;
    expect(reason.kind).toBe('heldBack');
  });

  it('starts a new run when the pipeline restarts', () => {
    const restart = { earlyUntil: 'b', lateFrom: 'c', confirm: 2 };
    expect(phasesOf(['t-a', 't-c', 't-a', 't-b', 't-c'], { restart })).toEqual([
      '1:a',
      '1:c',
      '2:a',
      '2:b',
      '2:c',
    ]);
    // A single early unit is not confirmed by the next one.
    expect(phasesOf(['t-a', 't-c', 't-a', 't-d'], { restart })).toEqual(['a', 'c', 'c', 'd']);
  });

  it('groups a tree folder into one unit per top-level run', () => {
    const dumps = treeDumps([
      ['t-a', [0]],
      ['cse', [1, 0]],
      ['t-c', [1, 1]],
      ['adaptor', [1]],
      ['cse', [2]],
    ]);
    const a = assignPhases(dumps, compile(TEST_SPEC));
    expect(a.byDump.map((p) => p.phase)).toEqual(['a', 'c', 'c', 'c', 'c']);
  });

  it('prefers the top-level dump of a unit over nested dumps', () => {
    const dumps = treeDumps([
      ['t-b-nested', [0, 0]],
      ['t-a', [0]],
    ]);
    expect(assignPhases(dumps, compile(TEST_SPEC)).byDump.map((p) => p.phase)).toEqual(['a', 'a']);
  });

  it('lets a nestedPriority phase win for the whole unit', () => {
    const dumps = treeDumps([
      ['t-d-prep', [0, 0]],
      ['t-c-config', [0, 1]],
      ['t-d-prep', [0, 2]],
      ['t-d', [0]],
    ]);
    const profile = compile({ ...TEST_SPEC, nestedPriority: ['c'] });
    expect(assignPhases(dumps, profile).byDump.map((p) => p.phase)).toEqual(['c', 'c', 'c', 'c']);
  });

  it('takes a majority vote over nested dumps, ties going to the first', () => {
    const vote = treeDumps([
      ['t-b', [0, 0]],
      ['t-c', [0, 1]],
      ['t-c', [0, 2]],
      ['adaptor', [0]],
    ]);
    expect(assignPhases(vote, compile(TEST_SPEC)).byDump[3]!.phase).toBe('c');
    const tie = treeDumps([
      ['t-c', [0, 0]],
      ['t-b', [0, 1]],
      ['adaptor', [0]],
    ]);
    expect(assignPhases(tie, compile(TEST_SPEC)).byDump[2]!.phase).toBe('c');
  });

  it('records the rule or inheritance as the reason', () => {
    const dumps = makeDumps([{ arg: 't-a' }, { arg: 'cse' }]);
    const a = assignPhases(dumps, compile(TEST_SPEC));
    expect(a.byDump[0]!.reason).toMatchObject({ kind: 'rule', passArg: 't-a' });
    expect(a.byDump[1]!.reason).toEqual({ kind: 'inherited' });
  });
});

describe('built-in IREE profile', () => {
  const iree = compile(IREE_PROFILE);
  const assign = (args: string[]) => {
    const dumps = makeDumps(args.map((arg) => ({ arg })));
    return assignPhases(dumps, iree).byDump.map((p) => p.phase);
  };

  it('keeps early device passes and iree-flow-canonicalize from moving the phase', () => {
    expect(
      assign([
        'iree-auto-input-conversion',
        'iree-import-public',
        'iree-abi-wrap-entry-points',
        'canonicalize',
        'iree-hal-assign-target-devices',
        'iree-hal-materialize-target-devices',
        'iree-hal-resolve-device-promises',
        'iree-hal-verify-devices',
        'iree-flow-canonicalize',
        'iree-global-opt-quantized-conv-to-conv',
        'iree-flow-canonicalize',
        'iree-global-opt-generalize-linalg-named-ops',
      ]),
    ).toEqual([
      'input',
      'input',
      'abi',
      'abi',
      'abi',
      'abi',
      'abi',
      'abi',
      'abi',
      'global-optimization',
      'global-optimization',
      'global-optimization',
    ]);
  });

  it('leaves the dispatch-creation passes that run in global optimization unmatched', () => {
    const dumps = makeDumps(
      [
        'iree-global-opt-a',
        'iree-dispatch-creation-insert-tensor-barriers',
        'iree-dispatch-creation-fold-unit-extent-dims-for-func',
        'iree-dispatch-creation-fold-reshapes-into-tensor-barriers',
      ].map((arg) => ({ arg })),
    );
    const byDump = assignPhases(dumps, iree).byDump;
    expect(byDump.map((p) => p.phase)).toEqual(Array(4).fill('global-optimization'));
    expect(byDump.slice(1).map((p) => p.reason.kind)).toEqual(Array(3).fill('inherited'));
  });

  it('holds back fold-unit-extent-dims during global optimization', () => {
    expect(
      assign([
        'iree-global-opt-a',
        'iree-dispatch-creation-fold-unit-extent-dims',
        'iree-global-opt-b',
        'iree-global-opt-c',
        'iree-dispatch-creation-form-dispatch-regions',
        'iree-dispatch-creation-x',
        'iree-dispatch-creation-y',
      ]),
    ).toEqual([
      'global-optimization',
      'global-optimization',
      'global-optimization',
      'global-optimization',
      'dispatch-creation',
      'dispatch-creation',
      'dispatch-creation',
    ]);
  });

  it('matches configuration passes by name in single files', () => {
    expect(
      assign([
        'iree-hal-materialize-interfaces',
        'iree-llvmcpu-select-lowering-strategy',
        'iree-hal-configure-target-executable-variants',
        'iree-codegen-gpu-materialize-user-configs',
      ]),
    ).toEqual([
      'executable-sources',
      'executable-configurations',
      'executable-configurations',
      'executable-configurations',
    ]);
  });
});
