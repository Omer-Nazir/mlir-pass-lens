import { describe, expect, it } from 'vitest';
import { loadDumpFile, readDumpText } from '../../src/core/dump/loadSource';
import { markContainerPasses } from '../../src/core/passes/containerPasses';
import { buildPassEntries, type PassEntry } from '../../src/core/passes/passEntries';
import { makeDumps } from './dumpBuilder';
import { FIXTURES } from './fixture';

const shape = (entries: PassEntry[]) =>
  entries.map((e) => [e.order, e.before?.index ?? null, e.after?.index ?? null]);

describe('buildPassEntries: pairing', () => {
  it('pairs a Before with the next After of the same pass and scope', () => {
    const dumps = makeDumps([
      { when: 'Before', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'cse', scope: 'f' },
    ]);
    expect(shape(buildPassEntries(dumps))).toEqual([[1, 0, 1]]);
  });

  it('leaves a Before unpaired when another Before of the pass comes first', () => {
    const dumps = makeDumps([
      { when: 'Before', arg: 'canonicalize', scope: 'f' },
      { when: 'Before', arg: 'canonicalize', scope: 'f' },
      { when: 'After', arg: 'canonicalize', scope: 'f' },
    ]);
    expect(shape(buildPassEntries(dumps))).toEqual([
      [1, 0, null],
      [2, 1, 2],
    ]);
  });

  it('pairs per scope', () => {
    const dumps = makeDumps([
      { when: 'Before', arg: 'cse', scope: 'f' },
      { when: 'Before', arg: 'cse', scope: 'g' },
      { when: 'After', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'cse', scope: 'g' },
    ]);
    expect(shape(buildPassEntries(dumps))).toEqual([
      [1, 0, 2],
      [2, 1, 3],
    ]);
  });

  it('places a paired container entry after its nested passes', () => {
    const dumps = makeDumps([
      { when: 'Before', arg: 'adaptor', container: true },
      { when: 'Before', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'adaptor' },
    ]);
    const entries = buildPassEntries(dumps);
    expect(shape(entries)).toEqual([
      [1, 1, 2],
      [2, 0, 3],
    ]);
    expect(entries.map((e) => e.isContainer)).toEqual([false, true]);
  });
});

describe('buildPassEntries: unchanged', () => {
  it('compares Before and After of a paired entry', () => {
    const dumps = makeDumps([
      { when: 'Before', arg: 'a', content: 'x' },
      { when: 'After', arg: 'a', content: 'x' },
      { when: 'Before', arg: 'b', content: 'x' },
      { when: 'After', arg: 'b', content: 'y' },
    ]);
    expect(buildPassEntries(dumps).map((e) => e.unchanged)).toEqual([true, false]);
  });

  it('compares an After with the previous After of the same scope', () => {
    const dumps = makeDumps([
      { arg: 'a', scope: 'f', content: 'x' },
      { arg: 'b', scope: 'g', content: 'x' },
      { arg: 'c', scope: 'f', content: 'x' },
      { arg: 'd', scope: 'g', content: 'z' },
      { arg: 'e', scope: 'h', content: 'x' },
    ]);
    const entries = buildPassEntries(dumps);
    expect(entries.map((e) => e.unchanged)).toEqual([false, false, true, false, false]);
    expect(entries.map((e) => e.previous?.index ?? null)).toEqual([null, null, 0, 1, null]);
  });

  it('counts a Before-only pass as unchanged only when the source has After dumps', () => {
    const mixed = makeDumps([
      { when: 'Before', arg: 'a' },
      { when: 'After', arg: 'a', content: 'changed' },
      { when: 'Before', arg: 'b' },
    ]);
    expect(buildPassEntries(mixed).map((e) => e.unchanged)).toEqual([false, true]);
    const beforeOnly = makeDumps([
      { when: 'Before', arg: 'a' },
      { when: 'Before', arg: 'b' },
    ]);
    expect(buildPassEntries(beforeOnly).map((e) => e.unchanged)).toEqual([false, false]);
  });

  it('skips Before dumps when finding the previous dump', () => {
    const dumps = makeDumps([
      { arg: 'a', content: 'x' },
      { when: 'Before', arg: 'b', content: 'y' },
      { arg: 'c', content: 'x' },
    ]);
    const entries = buildPassEntries(dumps);
    expect(entries.map((e) => e.previous?.index ?? null)).toEqual([null, 0, 0]);
    expect(entries.map((e) => e.unchanged)).toEqual([false, true, true]);
  });
});

describe('buildPassEntries on a single file', () => {
  it('numbers entries from 1 after the input entry 0', async () => {
    const source = await loadDumpFile(`${FIXTURES}/single/before-after.mlir`);
    const entries = buildPassEntries(source.dumps);
    expect(entries.map((e) => [e.order, e.primary.header.passArg])).toEqual([
      [0, 'input'],
      [1, 'canonicalize'],
      [2, 'cse'],
      [3, 'canonicalize'],
    ]);
    expect(entries.map((e) => e.unchanged)).toEqual([false, true, true, false]);
    expect(entries[2]!.after).toBeUndefined();
    expect(await readDumpText(source, entries[3]!.after!)).toContain('arith.constant 0');
  });
});

describe('markContainerPasses', () => {
  const adaptor = /^adaptor$/;
  it('marks a named container only when nested passes were dumped', () => {
    const dumps = makeDumps([
      { arg: 'cse', scope: 'f' },
      { arg: 'adaptor' },
      { arg: 'adaptor' },
      { when: 'Before', arg: 'adaptor' },
      { when: 'Before', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'cse', scope: 'f' },
      { when: 'After', arg: 'adaptor' },
      { when: 'Before', arg: 'adaptor' },
      { when: 'After', arg: 'adaptor' },
    ]);
    const entries = buildPassEntries(dumps);
    markContainerPasses(entries, dumps, adaptor);
    expect(entries.map((e) => [e.primary.header.passArg, e.isContainer])).toEqual([
      ['cse', false],
      ['adaptor', true],
      ['adaptor', false],
      ['cse', false],
      ['adaptor', true],
      ['adaptor', false],
    ]);
  });

  it('does not count the input or another container as a nested pass', () => {
    const dumps = makeDumps([{ arg: 'input' }, { arg: 'adaptor' }]);
    dumps[0]!.isInput = true;
    const entries = buildPassEntries(dumps);
    markContainerPasses(entries, dumps, adaptor);
    expect(entries[1]!.isContainer).toBe(false);
  });
});

describe('input IR scope', () => {
  it('shares the builtin.module scope of the first pass', async () => {
    const source = await loadDumpFile(`${FIXTURES}/single/module-scope.mlir`);
    const entries = buildPassEntries(source.dumps);
    expect(source.dumps[0]!.scopeKey).toBe('builtin.module');
    expect(entries[1]!.unchanged).toBe(true);
  });
});
