import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { targetAt } from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState } from '../../src/core/nav/navState';
import { buildGraph } from '../../src/core/ssa/graph';
import { graphHtml } from '../../src/ui/graph/graphHtml';
import { layoutGraph } from '../../src/webview/layout';
import { drawScene, SVG_NS } from '../../src/webview/scene';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };

const TEXT = [
  'func.func @f(%a: f32) -> f32 {',
  '  %0 = arith.addf %a, %a : f32',
  '  %1 = arith.negf %0 : f32',
  '  return %1 : f32',
  '}',
];

const page = graphHtml({ cspSource: '', nonce: '', scriptUri: '', view: '' });

describe('the outlines the graph draws', () => {
  it('each have a style in the page, so the co-focus outline shows', async () => {
    const graph = buildGraph(TEXT.join('\n'));
    const state = initialState(graph, focusAt(graph, 2, 2));
    const coFocus = nodeKey(targetAt(graph, 1, 2)!.node);
    const drawn = graphModel(graph, state, undefined, true);
    const model = {
      ...drawn,
      nodes: drawn.nodes.map((n) => (n.id === coFocus ? { ...n, coFocus: true } : n)),
    };
    const layout = await layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      new ELK(),
      (node, names, loose) => regionFrame(node, metrics, names, loose),
      (name) => junctionNameSize(name, metrics),
    );
    const layer = document.createElementNS(SVG_NS, 'g');
    drawScene(layer, model, layout, metrics);

    const classes = new Set(
      [...layer.querySelectorAll('[class$="outline"]')].map((e) => e.getAttribute('class')),
    );
    expect([...classes].sort()).toEqual(['co-focus-outline', 'mark-outline']);
    for (const name of classes)
      expect(page.split('\n').some((l) => l.startsWith(`#graph .${name} {`))).toBe(true);
  });
});
