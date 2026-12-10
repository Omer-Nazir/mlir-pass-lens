import { describe, expect, it } from 'vitest';
import {
  dumpRangeAt,
  findOp,
  findValue,
  GraphCache,
  opKey,
  valueKey,
} from '../../src/core/ssa/graphCache';

const TEXT = [
  'func.func @f(%arg0: i32) {',
  '  %0 = foo.op %arg0 : i32',
  '  foo.sink %0 : i32',
  '  return',
  '}',
  'func.func @g(%arg0: i32) {',
  '  %0 = foo.op %arg0 : i32',
  '  return',
  '}',
].join('\n');

describe('GraphCache', () => {
  it('builds once and rebuilds only when the text changes', () => {
    const cache = new GraphCache(TEXT);
    expect(cache.builds).toBe(1);
    expect(cache.update(TEXT)).toBe(false);
    expect(cache.builds).toBe(1);
    expect(cache.update(TEXT.replace('foo.sink', 'foo.drain'))).toBe(true);
    expect(cache.builds).toBe(2);
  });

  it('finds values and ops again after a rebuild by name and enclosing ops', () => {
    const cache = new GraphCache(TEXT);
    const g0 = cache.graph.values.find((v) => v.name === '%0' && v.span.line === 6)!;
    const key = valueKey(cache.graph, g0);
    expect(key).toBe('func.func@g/%0');
    const sink = cache.graph.structure.ops.find((o) => o.name === 'foo.sink')!;
    const sinkKey = opKey(cache.graph, sink);

    cache.update(['// moved', TEXT].join('\n'));
    expect(findValue(cache.graph, key)!.span.line).toBe(7);
    expect(findOp(cache.graph, sinkKey)!.startLine).toBe(3);
    cache.update(TEXT.replace('  %0 = foo.op %arg0 : i32\n  return\n}', '  return\n}'));
    expect(findValue(cache.graph, key)).toBeUndefined();
  });
});

describe('dumpRangeAt', () => {
  const lines = [
    '// -----// IR Dump After A: a //----- //', // 0
    'module {', // 1
    '}', // 2
    '// -----// IR Dump After B: b //----- //', // 3
    'module {', // 4
    '}', // 5
  ];
  it('picks the dump containing the line', () => {
    expect(dumpRangeAt(lines, 1)).toEqual({ start: 1, end: 2 });
    expect(dumpRangeAt(lines, 5)).toEqual({ start: 4, end: 5 });
    expect(dumpRangeAt(lines, 3)).toEqual({ start: 4, end: 5 });
  });
  it('analyses a text without headers whole', () => {
    expect(dumpRangeAt(['a', 'b', 'c'], 1)).toEqual({ start: 0, end: 2 });
  });
});
