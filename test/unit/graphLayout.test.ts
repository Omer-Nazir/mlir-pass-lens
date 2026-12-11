import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { expandLevels } from '../../src/core/nav/actions';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { layoutGraph } from '../../src/webview/layout';

const TEXT = [
  'func.func @d(%a: f32) -> f32 {',
  '  %0 = arith.negf %a : f32',
  '  %1 = arith.addf %0, %0 : f32',
  '  %2 = arith.mulf %0, %0 : f32',
  '  %3 = arith.subf %2, %1 : f32',
  '  return %3 : f32',
  '}',
];

describe('layoutGraph', () => {
  it('places every node and routes every edge downwards', async () => {
    const graph = buildGraph(TEXT.join('\n'));
    let state = initialState(graph, focusAt(graph, 1, 3)!);
    state = expandLevels(graph, state, state.focus.node, 'consumers', 'all');
    const model = graphModel(graph, state);
    const layout = await layoutGraph(model, () => ({ width: 120, height: 24 }), new ELK());
    expect([...layout.boxes.keys()].sort()).toEqual(model.nodes.map((n) => n.id).sort());
    expect(layout.edges).toHaveLength(model.edges.length);
    for (const edge of layout.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      expect(layout.boxes.get(edge.source)!.y).toBeLessThan(layout.boxes.get(edge.target)!.y);
    }
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it('drops edges to nodes the model does not have', async () => {
    const model = {
      nodes: [],
      edges: [{ source: 'op:1', target: 'op:2', kind: 'use' as const, value: '%0' }],
    };
    const layout = await layoutGraph(model, () => ({ width: 1, height: 1 }), new ELK());
    expect(layout.edges).toEqual([]);
  });
});
