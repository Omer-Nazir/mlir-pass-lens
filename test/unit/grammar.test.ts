import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_LENGTH,
  parseGrammar,
  tokenize,
  type Grammar,
} from '../../src/core/highlight/grammar';
import { toJsRegExp } from '../../src/core/highlight/grammarRegex';

/** A grammar in the shape of MLIR's: SSA values, ops, comments, strings and nested braces. */
const GRAMMAR = {
  scopeName: 'source.t',
  patterns: [{ include: '#comment' }, { include: '#op' }, { include: '#body' }],
  repository: {
    comment: { match: '//.*$', name: 'comment.line' },
    op: {
      match: '^\\s*(%\\w+(?:, %\\w+)*)\\s+=\\s+([\\w.]+)',
      captures: { '1': { patterns: [{ include: '#value' }] }, '2': { name: 'entity.op' } },
    },
    value: { match: '%\\w+', name: 'variable.value' },
    body: {
      patterns: [
        { include: '#value' },
        {
          begin: '"',
          end: '"',
          name: 'string.quoted',
          beginCaptures: { '0': { name: 'punctuation.begin' } },
          patterns: [{ match: '\\\\.', name: 'constant.escape' }],
        },
        { begin: '\\{', end: '\\}', contentName: 'meta.block', patterns: [{ include: '$self' }] },
        {
          match: '(tensor)<(\\d+)x(f32)>',
          captures: {
            '1': { name: 'type' },
            '2': { name: 'constant.dim' },
            '3': { name: 'type.elem' },
          },
        },
      ],
    },
  },
};

const grammar = parseGrammar(GRAMMAR)!;

/** Each token as `text:innermost scope` (`text` alone when only the grammar's scope applies). */
function show(g: Grammar, text: string): string[][] {
  const lines = text.split('\n');
  return tokenize(g, lines).map((tokens, i) =>
    tokens.map((t) => {
      const piece = lines[i]!.slice(t.start, t.end);
      return t.scopes.length > 1 ? `${piece}:${t.scopes.slice(1).join('>')}` : piece;
    }),
  );
}

describe('parseGrammar', () => {
  it('needs a scope name', () => {
    expect(parseGrammar({ patterns: [] })).toBeUndefined();
    expect(parseGrammar('grammar')).toBeUndefined();
  });

  it('skips repository entries and patterns that are not rules', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [1, { match: 'a', name: 'x' }],
      repository: { a: 2 },
    });
    expect(g?.patterns).toHaveLength(1);
    expect(g?.repository.size).toBe(0);
  });
});

describe('tokenize', () => {
  it('names matches, and the scopes of captured groups', () => {
    expect(show(grammar, '%a = arith.addf %b, %c')).toEqual([
      [
        '%a:variable.value',
        ' = ',
        'arith.addf:entity.op',
        ' ',
        '%b:variable.value',
        ', ',
        '%c:variable.value',
      ],
    ]);
  });

  it('tokenizes a captured group with its own patterns', () => {
    expect(show(grammar, '%a, %b = op')[0]).toEqual([
      '%a:variable.value',
      ', ',
      '%b:variable.value',
      ' = ',
      'op:entity.op',
    ]);
  });

  it('nests each group inside the groups and match around it', () => {
    const nested = parseGrammar({
      scopeName: 's',
      patterns: [
        {
          match: '(a(b)c)d',
          name: 'm',
          captures: { '1': { name: 'outer' }, '2': { name: 'inner' } },
        },
      ],
    })!;
    expect(show(nested, 'abcd')[0]).toEqual(['a:m>outer', 'b:m>outer>inner', 'c:m>outer', 'd:m']);
  });

  it('carries a begin rule over lines until its end, its content named apart', () => {
    expect(show(grammar, '{ %a\n%b }')).toEqual([
      ['{', ' :meta.block', '%a:meta.block>variable.value'],
      ['%b:meta.block>variable.value', ' :meta.block', '}'],
    ]);
  });

  it('scopes the text between begin and end, and the begin captures', () => {
    expect(show(grammar, '"a\\nb"')[0]).toEqual([
      '":string.quoted>punctuation.begin',
      'a:string.quoted',
      '\\n:string.quoted>constant.escape',
      'b:string.quoted',
      '":string.quoted',
    ]);
  });

  it('gives each capture of a type its own scope', () => {
    expect(show(grammar, 'tensor<4xf32>')[0]).toEqual([
      'tensor:type',
      '<',
      '4:constant.dim',
      'x',
      'f32:type.elem',
      '>',
    ]);
  });

  it('prefers the earliest match, then the end, then rules in order', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [
        { begin: '\\(', end: '\\)', name: 'paren', patterns: [{ match: '\\)\\)', name: 'never' }] },
        { match: 'ab', name: 'first' },
        { match: 'abc', name: 'second' },
      ],
    })!;
    expect(show(g, 'abc (x))')[0]).toEqual([
      'ab:first',
      'c ',
      '(:paren',
      'x:paren',
      '):paren',
      ')',
    ]);
  });

  it('runs a grammar that includes itself without looping', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [{ include: '#a' }],
      repository: {
        a: { patterns: [{ include: '#a' }, { include: '$self' }, { match: 'x', name: 'x' }] },
      },
    })!;
    expect(show(g, 'axa')[0]).toEqual(['a', 'x:x', 'a']);
  });

  it('steps over empty matches and empty begin and end without hanging', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [
        { match: '(?=b)', name: 'empty' },
        { begin: '(?=c)', end: '(?=c)', name: 'still' },
        { match: 'a', name: 'a' },
      ],
    })!;
    const tokens = tokenize(g, ['abcab'])[0]!;
    expect(tokens.map((t) => t.end - t.start).reduce((a, b) => a + b, 0)).toBe(5);
  });

  it('leaves out rules whose patterns JavaScript cannot run', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [
        { match: '\\Gx', name: 'anchored' },
        { match: '(?>x)', name: 'atomic' },
        { match: 'x', name: 'plain' },
      ],
    })!;
    expect(show(g, 'x')[0]).toEqual(['x:plain']);
  });

  it('leaves a line longer than the editor colours plain, and the state as it was', () => {
    const long = '%a'.repeat(MAX_LINE_LENGTH);
    const [first, second] = tokenize(grammar, ['{' + long, '%b']);
    expect(first).toEqual([{ start: 0, end: long.length + 1, scopes: ['source.t'] }]);
    expect(second?.[0]?.scopes).toEqual(['source.t', 'variable.value']);
  });

  it('matches an end pattern against the text its begin captured', () => {
    const g = parseGrammar({
      scopeName: 's',
      patterns: [{ begin: '(<+)', end: '\\1', name: 'quoted' }],
    })!;
    expect(show(g, '<<a<b<<c')[0]).toEqual(['<<:quoted', 'a<b:quoted', '<<:quoted', 'c']);
  });
});

describe('toJsRegExp', () => {
  it('rewrites \\h as a hex digit, in and out of a class', () => {
    expect(toJsRegExp('\\h+')?.test('fA9')).toBe(true);
    expect(toJsRegExp('[\\h_]+')?.exec('zz_f0')?.[0]).toBe('_f0');
  });

  it('keeps a ] that opens a class as a member', () => {
    expect(toJsRegExp('[]a]+')?.exec('x]a]')?.[0]).toBe(']a]');
    expect(toJsRegExp('[^]a]+')?.exec(']]bc')?.[0]).toBe('bc');
  });

  it('gives nothing for Oniguruma-only syntax or a broken pattern', () => {
    for (const source of ['\\Ga', '\\Aa', 'a\\z', '\\p{L}', '(?i)a', '(?>a)', 'a(', '\\'])
      expect(toJsRegExp(source), source).toBeUndefined();
  });

  it('does not read an escaped backslash as the start of an escape', () => {
    expect(toJsRegExp('\\\\G')?.test('\\G')).toBe(true);
  });
});
