import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandRegions, focusOfTarget, type Target, wholeGraph } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { addTags } from '../../src/core/nav/tags';
import { buildGraph } from '../../src/core/ssa/graph';
import { layoutGraph } from '../../src/webview/layout';
import {
  labelMiddle,
  nodeSize,
  regionFrame,
  TAG_SCALE,
  tagLine,
  tagLineMiddle,
  tagLineOf,
} from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';

/** A monospace font: every character as wide, at any size. */
const CHAR = 8;
const metrics = { measure: (text: string) => [...text].length * CHAR, lineHeight: 18 };
const characters = (n: number) => n * CHAR * TAG_SCALE;
const count = (text: string) => [...text].length * CHAR * TAG_SCALE;

describe('tagLine', () => {
  it('lists the tags separated by middots while they fit', () => {
    expect(tagLine(['check', 'bug 12'], characters(24), count)).toBe('check · bug 12');
  });

  it('ends in +N for the tags that do not fit', () => {
    const tags = ['check', 'bug 12', 'see pass 14'];
    expect(tagLine(tags, characters(24), count)).toBe('check · bug 12 · +1');
    expect(tagLine(tags, characters(12), count)).toBe('check · +2');
    expect(tagLine(tags, characters(40), count)).toBe('check · bug 12 · see pass 14');
  });

  it('shows the first tag however little room there is', () => {
    expect(tagLine(['check', 'bug 12'], 0, count)).toBe('check · +1');
  });

  it('cuts a tag longer than 16 characters, and ends it in an ellipsis', () => {
    expect(tagLine(['slow? check after LICM'], characters(24), count)).toBe('slow? check aft…');
    expect(tagLine(['exactly 16 chars'], characters(24), count)).toBe('exactly 16 chars');
    // By character, not by UTF-16 unit.
    expect(tagLine(['🔥'.repeat(20)], characters(24), count)).toBe(`${'🔥'.repeat(15)}…`);
  });
});

describe('a tagged node', () => {
  const plain = { label: '%next = arith.addf' };
  const tagged = { ...plain, tags: ['check', 'bug 12', 'see pass 14'] };

  it('is as an untagged one without tags', () => {
    expect(nodeSize({ ...plain, tags: [] }, metrics)).toEqual(nodeSize(plain, metrics));
    expect(tagLineOf(plain, metrics)).toBeUndefined();
  });

  it('is taller by a line in the smaller font, its label on the first line', () => {
    const { height } = nodeSize(tagged, metrics);
    const before = nodeSize(plain, metrics).height;
    expect(height).toBe(before + Math.ceil(18 * TAG_SCALE));
    expect(labelMiddle(tagged, height, metrics)).toBe(before / 2);
    expect(labelMiddle(plain, before, metrics)).toBe(before / 2);
    expect(tagLineMiddle(height, metrics)).toBeGreaterThan(before - 4);
    expect(tagLineMiddle(height, metrics)).toBeLessThan(height);
  });

  it('has room for at least 24 characters of tags, however short its label', () => {
    const short = { label: '%x', tags: ['input', 'bug 12', 'another tag', 'more'] };
    const line = tagLineOf(short, metrics)!;
    expect(line.text).toBe('input · bug 12 · +2');
    expect(line.width).toBeLessThanOrEqual(characters(24));
    // The node is wide enough for its tag line.
    expect(nodeSize(short, metrics).width).toBeGreaterThanOrEqual(Math.ceil(line.width + 16));
    expect(nodeSize(short, metrics).width).toBeGreaterThan(
      nodeSize({ label: '%x' }, metrics).width,
    );
  });

  it('fits as many tags as a long label leaves room for', () => {
    const long = { label: '%result_of_a_long_name = arith.addf', tags: tagged.tags };
    expect(tagLineOf(long, metrics)!.text).toBe('check · bug 12 · see pass 14');
    expect(nodeSize(long, metrics).width).toBe(nodeSize({ label: long.label }, metrics).width);
  });

  it("makes an open region's header taller", () => {
    const node = graphModel(loop, opened).nodes.find((n) => n.id === nodeKey(op('%r')))!;
    const header = (n: typeof node) => regionFrame(n, metrics, ['%i']).header;
    expect(header({ ...node, tags: ['hot loop'] })).toBe(header(node) + Math.ceil(18 * TAG_SCALE));
  });
});

const loop = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));
function op(name: string): Node {
  return {
    kind: 'op',
    op: loop.structure.ops.find((o) =>
      loop.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
    )!,
  };
}
const target = (node: Node): Target => ({ node, value: undefined, operand: undefined });
/** The whole graph, every region open, with %next in focus. */
const opened = expandRegions(
  loop,
  wholeGraph(loop, initialState(loop, focusOfTarget(loop, target(op('%next'))))),
  'all',
);

describe('the layout of tagged nodes', () => {
  async function laidOut(state: NavState) {
    const model = graphModel(loop, state);
    return layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      new ELK(),
      (node, names, loose) => regionFrame(node, metrics, names, loose),
    );
  }

  it('gives them their taller boxes, and keeps lines and other nodes clear of them', async () => {
    const tagged = addTags(
      addTags(addTags(opened, op('%next'), ['check', 'bug 12', 'see pass 14']), op('%r'), [
        'hot loop',
      ]),
      op('%m'),
      ['input'],
    );
    const [before, after] = await Promise.all([laidOut(opened), laidOut(tagged)]);
    const next = nodeKey(op('%next'));
    const box = after.boxes.get(next)!;
    expect(box.height).toBe(before.boxes.get(next)!.height + Math.ceil(18 * TAG_SCALE));
    // Lines leaving it start at its bottom; lines into it end at its top.
    for (const edge of after.edges) {
      if (edge.source === next && edge.kind === 'use')
        expect(edge.points[0]!.y).toBeCloseTo(box.y + box.height, 0);
      if (edge.target === next) expect(edge.points.at(-1)!.y).toBeCloseTo(box.y, 0);
    }
    // No node overlaps another.
    const nodes = graphModel(loop, tagged).nodes.map((n) => n.id);
    const drawn = [...after.boxes].filter(([id]) => nodes.includes(id) && !after.regions.has(id));
    for (const [id, a] of drawn)
      for (const [other, b] of drawn) {
        if (id >= other) continue;
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart, `${id} and ${other}`).toBe(true);
      }
  });
});
