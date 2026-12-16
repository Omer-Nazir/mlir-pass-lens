import { describe, expect, it } from 'vitest';
import { collapseProducers, expandProducers, targetAt } from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { fadeLayers, flashNodes } from '../../src/core/nav/flash';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: f32, %b: f32) -> f32 {', // 0
  '  %0 = arith.addf %a, %a : f32', // 1
  '  %1 = arith.negf %b : f32', // 2
  '  %2 = arith.mulf %0, %1 : f32', // 3
  '  %3 = arith.subf %2, %0 : f32', // 4
  '  return %3 : f32', // 5
  '}', // 6
];
const graph = buildGraph(TEXT.join('\n'));
const at = (line: number) => targetAt(graph, line, 2)!;
const key = (line: number) => nodeKey(at(line).node);

describe('flashNodes', () => {
  it('flashes what an expansion brings into view and what it reaches already shown', () => {
    const before = initialState(graph, focusAt(graph, 4, 2)!); // %3: shows %2 and %0
    const after = expandProducers(graph, before, at(3)); // %2's producers: %0 and %1
    expect([...flashNodes(graph, before, after)].sort()).toEqual([key(1), key(2)].sort());
  });

  it('flashes nothing when nothing is expanded', () => {
    const start = initialState(graph, focusAt(graph, 4, 2)!);
    const expanded = expandProducers(graph, start, at(3));
    expect(flashNodes(graph, expanded, collapseProducers(graph, expanded, at(3))).size).toBe(0);
    expect(flashNodes(graph, start, start).size).toBe(0);
  });
});

describe('fadeLayers', () => {
  /** The opacity of the first `m` layers stacked. */
  const stacked = (layers: number[], m: number) =>
    1 - layers.slice(0, m).reduce((clear, alpha) => clear * (1 - alpha), 1);

  it('stacks to the peak and falls evenly as layers come off', () => {
    const layers = fadeLayers(0.32, 20);
    expect(layers).toHaveLength(20);
    for (let m = 0; m <= 20; m++) expect(stacked(layers, m)).toBeCloseTo((0.32 * m) / 20, 10);
  });

  it('gives every layer some opacity', () => {
    for (const alpha of fadeLayers(0.32, 20)) {
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(0.32);
    }
  });
});
