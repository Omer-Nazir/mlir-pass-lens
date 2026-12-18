import { describe, expect, it } from 'vitest';
import type { GraphNode } from '../../src/core/graph/graphModel';
import {
  boundTooltip,
  contextTooltip,
  tooltipText,
  wayTooltip,
} from '../../src/webview/tooltipText';

/** Not marked in the navigation view, so nothing about the focus. */
const PLAIN = {
  tint: { role: 'plain', level: undefined },
  loopLevels: undefined,
  pinned: false,
  grouped: false,
  tags: [] as string[],
  operandGroups: undefined,
} as const;

const standing = (tint: GraphNode['tint'], loopLevels?: GraphNode['loopLevels']) =>
  tooltipText({ ...PLAIN, summary: 'op', types: [], tint, loopLevels });

describe('boundTooltip', () => {
  it("says which value a loop's start, step or end is, then shows its node's tooltip", () => {
    const node = {
      ...PLAIN,
      summary: '%c1 = arith.constant 1 : index',
      types: [{ name: '%c1', type: 'index' }],
    };
    expect(boundTooltip({ role: 'step', value: '%c1' }, node)).toBe(
      `step = %c1\n\n${tooltipText(node)}`,
    );
  });
});

describe('group tooltips', () => {
  const group = { key: 'group:8,9', name: 'update', count: 2, ops: ['%next', '%s'], open: false };
  const summary = '%next = arith.addf\n%s = arith.addf';

  it("lists a closed group's ops", () => {
    expect(tooltipText({ ...PLAIN, summary, types: [], group })).toBe(
      `Group of 2 ops:\n${summary}`,
    );
  });

  it("lists an open group's ops, and says nothing of an op not shown", () => {
    const box = { summary, types: [], operandGroups: undefined, group: { ...group, open: true } };
    expect(contextTooltip(box)).toBe(`Group of 2 ops:\n${summary}`);
  });
});

describe('contextTooltip', () => {
  it('says the op is not shown itself, then which op it is', () => {
    const types = [{ name: '%r', type: 'f32' }];
    expect(contextTooltip({ summary: '%r = scf.for', types, operandGroups: undefined })).toMatch(
      /^Not shown itself: .*\n\n%r = scf\.for\n\n%r : f32$/,
    );
  });
});

describe('tooltipText', () => {
  it("names an op's ins and outs after its summary, and says when a group is empty", () => {
    const text = tooltipText({
      ...PLAIN,
      summary: '%mm = op ins(%A, %B) outs(%f) (%c8)',
      types: [{ name: '%mm', type: 'tensor<4xf32>' }],
      operandGroups: { ins: ['%A', '%B'], outs: ['%f'], other: ['%c8'] },
    });
    expect(text).toBe(
      '%mm = op ins(%A, %B) outs(%f) (%c8)\n\nins: %A, %B\nouts: %f\n\n%mm : tensor<4xf32>',
    );
    const empty = { ins: [], outs: ['%e'], other: [] };
    expect(tooltipText({ ...PLAIN, summary: 'op', types: [], operandGroups: empty })).toBe(
      'op\n\nins: none\nouts: %e',
    );
  });

  it('shows the summary, then each known type on its own line', () => {
    expect(
      tooltipText({
        ...PLAIN,
        summary: '%5:2 = scf.for %i = %a to %b step %c iter_args(%x = %y, %z = %w)',
        types: [
          { name: '%5#0', type: 'tensor<4x8xf32>' },
          { name: '%5#1', type: undefined },
          { name: '%5#2', type: 'index' },
        ],
      }),
    ).toBe(
      '%5:2 = scf.for %i = %a to %b step %c iter_args(%x = %y, %z = %w)\n\n%5#0 : tensor<4x8xf32>\n%5#2 : index',
    );
  });

  it('shows the summary alone when no type is known', () => {
    expect(tooltipText({ ...PLAIN, summary: 'func.return', types: [] })).toBe('func.return');
  });

  it('says a node is pinned, under where it stands', () => {
    const node = { ...PLAIN, summary: 'op', types: [], pinned: true };
    expect(tooltipText(node)).toBe('Pinned\n\nop');
    expect(tooltipText({ ...node, tint: { role: 'focus', level: undefined } })).toBe(
      '◆  Focus\nPinned\n\nop',
    );
  });

  it('lists every tag of a node in full, under its other marks', () => {
    const tags = ['check', 'slow? check after LICM', 'bug 12'];
    const node = { ...PLAIN, summary: 'op', types: [], pinned: true, tags };
    expect(tooltipText(node)).toBe('Pinned\nTags: check · slow? check after LICM · bug 12\n\nop');
    expect(tooltipText({ ...node, pinned: false, tags: ['a'] })).toBe('Tags: a\n\nop');
  });

  it('says a node is one of those the focus was followed to', () => {
    const node = { ...PLAIN, summary: 'op', types: [], grouped: true };
    expect(tooltipText(node)).toBe('One of the ops the focus became in this pass\n\nop');
  });

  it('starts with the badge and how far the node is from the focus', () => {
    expect(standing({ role: 'focus', level: undefined })).toBe('◆  Focus\n\nop');
    expect(standing({ role: 'producer', level: 2 })).toBe(
      '▲2  Producer, 2 steps before the focus\n\nop',
    );
    expect(standing({ role: 'consumer', level: 1 })).toBe(
      '▼1  Consumer, 1 step after the focus\n\nop',
    );
    expect(standing({ role: 'related', level: undefined })).toBe(
      '◇  Related: neither a producer nor a consumer of the focus\n\nop',
    );
  });

  it('gives a loop node its steps each way', () => {
    expect(standing({ role: 'loop', level: 1 }, { producer: 2, consumer: 1 })).toBe(
      '↻1  On a loop through the focus: 2 steps before it, 1 step after it\n\nop',
    );
    expect(standing({ role: 'loop', level: 1, steps: [2] })).toBe(
      '↻1.2  On a loop through the focus\n\nop',
    );
  });

  it('places a node in an opened region by the op the region belongs to', () => {
    expect(standing({ role: 'consumer', level: 1, steps: [2] })).toBe(
      '▼1.2  Consumer, in the region of an op 1 step after the focus\n\nop',
    );
    expect(standing({ role: 'producer', level: 0, steps: [1] })).toBe(
      "▲0.1  Producer, in the focus's own region\n\nop",
    );
  });

  it('says what a click on an arrow does', () => {
    expect(wayTooltip({ expanded: [] }, 'producers')).toBe('Expand Producers');
    expect(wayTooltip({ expanded: ['consumers'] }, 'consumers')).toBe('Collapse Consumers');
  });
});
