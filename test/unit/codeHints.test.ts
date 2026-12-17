import { describe, expect, it } from 'vitest';
import { type CodePiece, withHints } from '../../src/core/graph/codeHints';

const HINTS = [
  { line: 1, column: 9, text: '← %x' },
  { line: 1, column: 20, text: '← %b (out)' },
];
const LABEL = '(%in: f32, %out: f32):';
const textOf = (pieces: readonly CodePiece[]) =>
  pieces.map((p) => ('hint' in p ? '' : p.text)).join('');

describe('withHints', () => {
  it('puts each hint at its column of its line', () => {
    expect(withHints([[{ text: 'a' }], [{ text: LABEL }]], HINTS)).toEqual([
      [{ text: 'a' }],
      [
        { text: '(%in: f32' },
        { hint: '← %x' },
        { text: ', %out: f32' },
        { hint: '← %b (out)' },
        { text: '):' },
      ],
    ]);
  });

  it('cuts a coloured run only where a hint is inside it, and keeps its colour', () => {
    const runs = [
      { text: '(%in: ', style: 0 },
      { text: 'f32', style: 1 },
      { text: ', %out: f32):', style: 2 },
    ];
    expect(withHints([[], runs], HINTS)[1]).toEqual([
      { text: '(%in: ', style: 0 },
      { text: 'f32', style: 1 },
      { hint: '← %x' },
      { text: ', %out: f32', style: 2 },
      { hint: '← %b (out)' },
      { text: '):', style: 2 },
    ]);
  });

  it('leaves the text as it is, wherever the hints are and in whatever order', () => {
    for (let column = 0; column <= LABEL.length; column++) {
      const hints = [
        { line: 0, column, text: 'first' },
        { line: 0, column: 3, text: 'second' },
      ];
      const pieces = withHints(
        [[{ text: LABEL.slice(0, 5) }, { text: LABEL.slice(5) }]],
        hints,
      )[0]!;
      expect(textOf(pieces)).toBe(LABEL);
      const at = pieces.findIndex((p) => 'hint' in p && p.hint === 'first');
      expect(textOf(pieces.slice(0, at))).toBe(LABEL.slice(0, column));
    }
  });

  it('puts a hint at the end of a line last', () => {
    expect(withHints([[{ text: 'ab' }], []], [{ line: 0, column: 2, text: 'h' }])).toEqual([
      [{ text: 'ab' }, { hint: 'h' }],
      [],
    ]);
  });
});
