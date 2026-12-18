import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import { expandRegions, focusHere, focusOfTarget, wholeGraph } from '../../src/core/nav/actions';
import { type Node, nodeKey } from '../../src/core/nav/dataflow';
import { groupOps, openGroup } from '../../src/core/nav/groupActions';
import { groupKey } from '../../src/core/nav/groups';
import { initialState, type NavState } from '../../src/core/nav/navState';
import { neighbourhood, type Selection } from '../../src/core/nav/selection';
import { buildGraph } from '../../src/core/ssa/graph';
import type { Op } from '../../src/core/ssa/structure';
import { type Box, type Layout, layoutGraph } from '../../src/webview/layout';
import { FOCUS_FOREGROUND } from '../../src/webview/nodeColors';
import { paint } from '../../src/webview/paint';
import { groupAt } from '../../src/webview/regionAt';
import { drawScene, SVG_NS } from '../../src/webview/scene';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from '../unit/fixture';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const graph = buildGraph(new TextDecoder().decode(fixtureBytes('nav/loop.mlir')));

function op(name: string): Op {
  return graph.structure.ops.find((o) =>
    graph.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
  )!;
}
const node = (o: Op): Node => ({ kind: 'op', op: o });
const id = (name: string) => nodeKey(node(op(name)));

/** The whole graph with the regions of `%r` open, and `%next`, `%s` grouped as `update`. */
const start = expandRegions(graph, wholeGraph(graph, initialState(graph, undefined)), 'all');
const update = [op('%next'), op('%s')];
const key = groupKey(update);
const closed = groupOps(graph, start, update, 'update');

interface Drawn {
  model: GraphModel;
  layout: Layout;
  layer: SVGGElement;
}

async function draw(state: NavState, selection?: Selection): Promise<Drawn> {
  const model = graphModel(graph, state);
  const layout = await layoutGraph(
    model,
    (n, loopVariable) => nodeSize(n, metrics, loopVariable),
    new ELK(),
    (n, names, loose) => regionFrame(n, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
  );
  const svg = document.createElementNS(SVG_NS, 'svg');
  const layer = document.createElementNS(SVG_NS, 'g');
  svg.append(layer);
  drawScene(layer, model, layout, metrics);
  const focus = model.nodes.find((n) => n.focus)?.id;
  const selected = selection ?? { id: focus, direct: false };
  paint(layer, neighbourhood(model.nodes, model.edges, selected, layout.edges), 'dark');
  return { model, layout, layer };
}

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const groupNode = (layer: SVGGElement, of = key) =>
  [...layer.querySelectorAll<SVGGElement>('.node.group')].find((g) => g.dataset['id'] === of);
const groupParts = (layer: SVGGElement, of = key) =>
  [...layer.querySelectorAll<SVGGElement>('.group-box')].filter((g) => g.dataset['section'] === of);

describe('a closed group', () => {
  it('is an unfilled node with a dashed outline, its name, its op count and a chevron', async () => {
    const { layout, layer } = await draw(closed);
    const g = groupNode(layer)!;
    expect(g).toBeDefined();
    // No opaque base: only a transparent area for the pointer, and the outline.
    expect(g.querySelector('.node-base')).toBeNull();
    expect(g.querySelector('.group-hit')).not.toBeNull();
    const tint = g.querySelector<SVGRectElement>('.tint')!;
    expect(tint.style.getPropertyValue('fill')).toBe('none');
    expect(tint.style.getPropertyValue('stroke')).toBe('var(--vscode-descriptionForeground)');
    expect(g.classList.contains('coloured')).toBe(false);
    const label = g.querySelector<SVGTextElement>('.label')!;
    expect(label.textContent).toBe('update · 2 ops');
    expect(label.style.getPropertyValue('fill')).toBe('');
    const toggle = g.querySelector<SVGGElement>('.region-toggle')!;
    expect(toggle.dataset['group']).toBe(key);
    // Its box has room for the chevron and the whole line.
    const box = layout.boxes.get(key)!;
    expect(box.width).toBeGreaterThanOrEqual(
      nodeSize({ label: 'update · 2 ops', region: 'closed' }, metrics).width,
    );
    expect(inside(box, layout.boxes.get(id('%r'))!)).toBe(true);
  });

  it('takes the colour of the focus inside it in its outline and name, and stays unfilled', async () => {
    const target = { node: node(op('%next')), value: undefined, operand: undefined };
    const focused = focusHere(graph, closed, focusOfTarget(graph, target));
    const { layer } = await draw(focused);
    const g = groupNode(layer)!;
    expect(g.classList.contains('coloured')).toBe(true);
    const tint = g.querySelector<SVGRectElement>('.tint')!;
    expect(tint.style.getPropertyValue('fill')).toBe('none');
    expect(tint.style.getPropertyValue('stroke')).toBe(FOCUS_FOREGROUND);
    expect(g.querySelector<SVGTextElement>('.label')!.style.getPropertyValue('fill')).toBe(
      FOCUS_FOREGROUND,
    );
  });

  it('takes the probed colour when probed by its key', async () => {
    const { layer } = await draw(closed, { id: key, direct: false });
    const g = groupNode(layer)!;
    expect(g.classList.contains('selected')).toBe(true);
    expect(g.classList.contains('coloured')).toBe(true);
    expect(g.querySelector<SVGRectElement>('.tint')!.style.getPropertyValue('fill')).toBe('none');
  });
});

describe('an open group', () => {
  it('is a dashed box around its ops, named at the top, with a chevron that closes it', async () => {
    const { model, layout, layer } = await draw(openGroup(closed, key));
    expect(groupNode(layer)).toBeUndefined();
    const parts = groupParts(layer);
    expect(parts).toHaveLength(2);
    const [body, head] = parts as [SVGGElement, SVGGElement];
    expect(body.querySelector('.section-outline')).not.toBeNull();
    // No solid border and no fill of its own.
    expect(body.querySelector('.node-base, .tint')).toBeNull();
    expect(head.querySelector('.label')!.textContent).toBe('update');
    expect(head.querySelector<SVGGElement>('.region-toggle')!.dataset['group']).toBe(key);
    const box = layout.boxes.get(key)!;
    for (const name of ['%next', '%s']) expect(inside(layout.boxes.get(id(name))!, box)).toBe(true);
    expect(inside(box, layout.boxes.get(id('%r'))!)).toBe(true);
    // Under its name, the colour of the loop's box it stands in.
    expect(head.dataset['owner']).toBe(id('%r'));
    const loopTint = [...layer.querySelectorAll<SVGGElement>('.node.region')]
      .find((g) => g.dataset['id'] === id('%r'))!
      .querySelector<SVGRectElement>('.tint')!
      .style.getPropertyValue('fill');
    expect(head.querySelector<SVGRectElement>('.tint')!.style.getPropertyValue('fill')).toBe(
      loopTint,
    );
    expect(model.boxes.find((b) => b.id === key)?.group?.open).toBe(true);
  });

  it('is found by its header, and by the empty space in its box, for its menu', async () => {
    const { model, layout, layer } = await draw(openGroup(closed, key));
    const head = groupParts(layer).find((g) => g.classList.contains('context'))!;
    const header = head.querySelector('.header')!;
    const found = header.closest<SVGGElement>('.context')!.dataset['id'];
    expect(model.boxes.find((b) => b.id === found)?.group?.key).toBe(key);
    // Inside the box, below its header and beside its ops.
    const box = layout.boxes.get(key)!;
    expect(groupAt(layout, [key], { x: box.x + 2, y: box.y + box.height - 2 })).toBe(key);
    // In the loop's box but outside the group's, the loop's.
    const loop = layout.boxes.get(id('%r'))!;
    expect(groupAt(layout, [key], { x: loop.x + 2, y: loop.y + loop.height - 2 })).toBeUndefined();
  });
});

describe('nested groups', () => {
  const outerOps = [op('%in'), ...update];
  const outer = groupKey(outerOps);
  const both = groupOps(graph, closed, outerOps, 'outer');

  it('draw a closed group in the box of the open one around it', async () => {
    const { layout, layer } = await draw(openGroup(both, outer));
    expect(groupNode(layer)).toBeDefined();
    expect(groupParts(layer, outer)).toHaveLength(2);
    expect(inside(layout.boxes.get(key)!, layout.boxes.get(outer)!)).toBe(true);
    expect(inside(layout.boxes.get(id('%in'))!, layout.boxes.get(outer)!)).toBe(true);
  });

  it('lay out open boxes inside each other, each showing the loop box under its name', async () => {
    const { layout, layer } = await draw(openGroup(openGroup(both, outer), key));
    const [inner, around] = [layout.boxes.get(key)!, layout.boxes.get(outer)!];
    expect(inside(inner, around)).toBe(true);
    expect(inside(around, layout.boxes.get(id('%r'))!)).toBe(true);
    for (const name of ['%next', '%s'])
      expect(inside(layout.boxes.get(id(name))!, inner)).toBe(true);
    for (const of of [key, outer])
      for (const part of groupParts(layer, of)) expect(part.dataset['owner']).toBe(id('%r'));
  });

  it('vanish with a closed group around them', async () => {
    const { layer } = await draw(both);
    expect(groupNode(layer, outer)!.querySelector('.label')!.textContent).toBe('outer · 3 ops');
    expect(groupNode(layer)).toBeUndefined();
    expect(groupParts(layer)).toHaveLength(0);
  });
});
