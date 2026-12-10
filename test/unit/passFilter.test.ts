import { describe, expect, it } from 'vitest';
import { buildPassEntries } from '../../src/core/passes/passEntries';
import { filterTerms, matchesFilter } from '../../src/core/passes/passFilter';
import { buildPassTree } from '../../src/core/passes/passTree';
import { makeDumps } from './dumpBuilder';

describe('pass filter', () => {
  const entries = buildPassEntries(
    makeDumps([
      { arg: 'canonicalize', scope: 'main' },
      { arg: 'cse', scope: 'helper' },
      { arg: 'iree-flow-canonicalize' },
    ]),
  );
  const matching = (text: string) =>
    entries.filter((e) => matchesFilter(e, filterTerms(text))).map((e) => e.order);

  it('matches pass argument, class name and scope, case-insensitively', () => {
    expect(matching('CANON')).toEqual([1, 3]);
    expect(matching('cse')).toEqual([2]); // class name CSE, arg cse
    expect(matching('@helper')).toEqual([2]);
    expect(matching('func.func')).toEqual([1, 2]);
  });

  it('requires every space-separated term to match', () => {
    expect(matching('canon main')).toEqual([1]);
    expect(matching('  canon   iree ')).toEqual([3]);
    expect(matching('canon nothing')).toEqual([]);
  });

  it('matches everything when empty', () => {
    expect(matching('')).toEqual([1, 2, 3]);
  });

  it('narrows the tree', () => {
    const tree = buildPassTree(entries, {
      mode: 'flat',
      showUnchanged: false,
      filter: filterTerms('canon'),
    });
    expect(tree.nodes.map((n) => (n.kind === 'entry' ? n.entry.order : -1))).toEqual([1, 3]);
  });
});
