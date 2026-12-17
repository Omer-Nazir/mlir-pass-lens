import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { type GraphModel, graphModel } from '../../src/core/graph/graphModel';
import {
  canOpenRegion,
  expandConsumers,
  expandLevels,
  hideNode,
  openRegion,
  unfocus,
} from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeOfValue } from '../../src/core/nav/dataflow';
import { focusAt } from '../../src/core/nav/focusAt';
import { initialState, type NavState, visibleNodes } from '../../src/core/nav/navState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { type Box, type Layout, layoutGraph, placeOf } from '../../src/webview/layout';
import { viewEntries } from '../../src/webview/nodeActions';
import { regionAt } from '../../src/webview/regionAt';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';
import { fixtureBytes } from './fixture';
import { caseGraph } from './memrefCases';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const layOut = (model: GraphModel): Promise<Layout> =>
  layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
  );

const LOOP = new TextDecoder().decode(fixtureBytes('nav/loop.mlir'));
const graph = buildGraph(LOOP);

/** Focused on the value whose definition the text `of` starts. */
function focused(of: string, on: SsaGraph = graph): NavState {
  const lines = on.structure.scanned.lines;
  const line = lines.findIndex((l) => l.includes(of));
  return initialState(on, focusAt(on, line, lines[line]!.indexOf(of) + 1)!);
}
const on = (node: Node) => ({ node, value: undefined, operand: undefined });
const value = (name: string, from: SsaGraph = graph): Node =>
  nodeOfValue(from.values.find((v) => v.name === name)!);
const opAt = (line: number, from: SsaGraph = graph): Node => ({
  kind: 'op',
  op: from.structure.ops.find((o) => o.startLine === line)!,
});
/** The state with one more node shown. */
const showing = (state: NavState, node: Node): NavState => ({
  ...state,
  anchors: new Map([...state.anchors, [nodeKey(node), node]]),
});
const levels = (state: NavState, count: number): NavState =>
  (['producers', 'consumers'] as const).reduce(
    (s, way) => expandLevels(graph, s, s.focus!.node, way, count),
    state,
  );

/** What is in which box: each node's and box's label, with that of the box around it and the section. */
function placesOf({ nodes, boxes }: GraphModel): Record<string, string> {
  const labels = new Map([...nodes, ...boxes].map((n) => [n.id, n]));
  return Object.fromEntries(
    [...nodes, ...boxes].map((n) => {
      const around = n.box === undefined ? undefined : labels.get(n.box)!;
      const section = n.section === undefined ? '' : ` ${around!.sections![n.section]}`;
      return [n.label, around ? `${around.label}${section}` : ''];
    }),
  );
}

const inside = (a: Box, b: Box): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

describe('the box of an op that is not shown, around its shown argument', () => {
  it('nests as the ops do, and has the argument and the shown ops of its region', () => {
    const model = graphModel(graph, focused('%m = '));
    expect(model.boxes.map((b) => b.label)).toEqual(['func.func', '%r:2 = scf.for']);
    expect(placesOf(model)).toEqual({
      'func.func': '',
      '%x': 'func.func',
      '%r:2 = scf.for': 'func.func',
      '%acc': '%r:2 = scf.for',
      '%m = arith.mulf': '%r:2 = scf.for',
      '%in = scf.for': '%r:2 = scf.for',
    });
  });

  it('is drawn round them, with the argument named in its strip', async () => {
    const model = graphModel(graph, focused('%m = '));
    const layout = await layOut(model);
    const id = (label: string) =>
      [...model.nodes, ...model.boxes].find((n) => n.label === label)!.id;
    const box = (label: string) => layout.boxes.get(id(label))!;
    expect(inside(box('%r:2 = scf.for'), box('func.func'))).toBe(true);
    for (const label of ['%m = arith.mulf', '%in = scf.for'])
      expect(inside(box(label), box('%r:2 = scf.for'))).toBe(true);
    const names = (label: string) => layout.strips.get(id(label))!.map((n) => n.name);
    expect(names('func.func')).toEqual(['%x']);
    expect(names('%r:2 = scf.for')).toEqual(['%acc']);
    for (const label of ['%x', '%acc']) expect(layout.boxes.has(id(label))).toBe(false);
    for (const edge of layout.edges) expect(edge.points.length).toBeGreaterThan(1);
    // Where the view centres on an argument in focus: its name.
    expect(placeOf(layout, id('%acc'))!.y).toBe(box('%r:2 = scf.for').y);
    expect(placeOf(layout, id('%m = arith.mulf'))!.y).toBe(box('%m = arith.mulf').y + 13);
  });

  it('shows nothing else, and changes nothing about the view', () => {
    const state = focused('%m = ');
    const model = graphModel(graph, state);
    const visible = visibleNodes(graph, state);
    expect(model.nodes.map((n) => n.id).sort()).toEqual([...visible.keys()].sort());
    expect(state.opened.size).toBe(0);
    for (const { id } of model.boxes) {
      expect(visible.has(id)).toBe(false);
      expect(model.edges.some((e) => e.source === id || e.target === id)).toBe(false);
    }
    expect(canOpenRegion(graph, state, opAt(2))).toBe(false);
    // Its parent is still a shown op, and there is none.
    expect(model.nodes.map((n) => n.parent)).toEqual(model.nodes.map(() => undefined));
  });

  it('goes away with the last of its arguments', () => {
    const boxes = (state: NavState) => graphModel(graph, state).boxes.map((b) => b.label);
    const state = focused('%m = ');
    const without = hideNode(graph, state, on(value('%x')));
    expect(boxes(without)).toEqual(['%r:2 = scf.for']);
    expect(boxes(hideNode(graph, without, on(value('%acc'))))).toEqual([]);
    // With two, it stays for the other.
    const two = showing(state, value('%init'));
    expect(boxes(hideNode(graph, two, on(value('%x'))))).toEqual(['func.func', '%r:2 = scf.for']);
  });

  it('is the op itself once that is shown', () => {
    const state = showing(focused('%m = '), opAt(2));
    const model = graphModel(graph, state);
    expect(model.boxes.map((b) => b.label)).toEqual(['func.func']);
    const loop = model.nodes.find((n) => n.label === '%r:2 = scf.for')!;
    expect(loop.region).toBe('closed');
    expect(placesOf(model)).toMatchObject({
      '%r:2 = scf.for': 'func.func',
      '%acc': '%r:2 = scf.for',
      '%m = arith.mulf': '%r:2 = scf.for',
    });
    const open = graphModel(graph, openRegion(graph, state, on(opAt(2))));
    expect(open.nodes.find((n) => n.id === loop.id)!.region).toBe('open');
  });

  it('has the argument and ops of each region of a while loop in its own section', async () => {
    const one = graphModel(graph, focused('%c = '));
    expect(placesOf(one)).toEqual({
      '%w = scf.while': '',
      '%v': '%w = scf.while before',
      '%c = arith.cmpf': '%w = scf.while before',
      'scf.condition': '%w = scf.while before',
      '%lim = arith.constant': '',
    });
    const both = graphModel(graph, levels(focused('%d = '), 2));
    expect(placesOf(both)).toMatchObject({
      '%w = scf.while': 'func.func',
      '%v': '%w = scf.while before',
      'scf.condition': '%w = scf.while before',
      '%u': '%w = scf.while do',
      '%d = arith.mulf': '%w = scf.while do',
      'scf.yield': '%w = scf.while do',
    });
    const layout = await layOut(both);
    const sections = [...layout.sections].map(([id, s]) => ({ ...s, box: layout.boxes.get(id)! }));
    expect(sections.map((s) => s.name)).toEqual(['before', 'do']);
    expect(sections[0]!.box.y + sections[0]!.box.height).toBeLessThan(sections[1]!.box.y);
    const whole = layout.boxes.get(both.boxes.find((b) => b.label === '%w = scf.while')!.id)!;
    for (const { box } of sections) expect(inside(box, whole)).toBe(true);
  });

  it.each([
    [
      'linalg.generic',
      [
        'func.func @f(%t: tensor<4xf32>) {',
        '  %g = linalg.generic ins(%t : tensor<4xf32>) outs(%t : tensor<4xf32>) {',
        '  ^bb0(%in: f32, %out: f32):',
        '    %s = arith.addf %in, %out : f32',
        '    linalg.yield %s : f32',
        '  } -> tensor<4xf32>',
        '  return',
        '}',
      ],
      '%g = linalg.generic',
      ['%in', '%out'],
    ],
    [
      'flow.dispatch.workgroups',
      [
        'func.func @f(%t: tensor<4xf32>) {',
        '  %g = flow.dispatch.workgroups(%t) : (tensor<4xf32>) -> tensor<4xf32> =',
        '      (%arg1: !t<readonly>, %arg2: !t<writeonly>) {',
        '    %s = dispatch.tensor.load %arg1 : !t<readonly> -> tensor<4xf32>',
        '    dispatch.tensor.store %s, %arg2 : tensor<4xf32> -> !t<writeonly>',
        '    flow.return',
        '  }',
        '  return',
        '}',
      ],
      '%g = flow.dispatch.workgroups',
      ['%arg1'],
    ],
  ])('is drawn for a %s', async (_, lines, label, args) => {
    const other = buildGraph(lines.join('\n'));
    const model = graphModel(other, focused('%s = ', other));
    expect(model.boxes.map((b) => b.label)).toEqual([label]);
    const layout = await layOut(model);
    expect(layout.strips.get(model.boxes[0]!.id)!.map((n) => n.name)).toEqual(args);
  });

  it('names an argument nothing shown uses: it is why the box is there', async () => {
    const alone = { ...focused('%sum = '), points: new Map() };
    for (const state of [alone, unfocus(graph, alone)]) {
      const model = graphModel(graph, state);
      expect(model.nodes.map((n) => n.label)).toEqual(['%sum']);
      const layout = await layOut(model);
      expect([...layout.strips.values()].flat()).toMatchObject([{ name: '%sum', used: false }]);
    }
  });

  it('is empty space to the pointer: its menu is that of what is around it', async () => {
    const model = graphModel(graph, focused('%m = '));
    const layout = await layOut(model);
    const { x, y } = layout.boxes.get(model.boxes[1]!.id)!;
    expect(layout.regions.size).toBe(0);
    expect(regionAt(layout, { x: x + 2, y: y + 2 })).toBeUndefined();
    const labels = viewEntries(model.nodes, undefined).map((e) => e.label);
    expect(labels).toEqual(viewEntries(model.nodes, model.boxes[1]!.id).map((e) => e.label));
    // The shown loop in it is one of the outermost shown ops.
    expect(labels).toContain('Expand Regions');
  });

  it('leaves a loop drawn round its iterations only when the loop is drawn', async () => {
    const memory = caseGraph(24);
    const load = focused('%x = ', memory);
    const shown = expandConsumers(memory, load, on(value('%z', memory)));
    const model = graphModel(memory, shown);
    const next = model.edges.filter((e) => e.kind === 'next');
    expect(next).toHaveLength(1);
    // The function's box is there for %j, the loop's isn't: the line doesn't go round the function.
    expect(model.boxes.map((b) => b.label)).toEqual(['func.func']);
    expect(next[0]!.loop).toBeUndefined();
    expect((await layOut(model)).labels).toEqual([]);
    // With the loop's variable shown, its box is.
    const boxed = graphModel(memory, showing(shown, value('%k', memory)));
    expect(boxed.edges.find((e) => e.kind === 'next')!.loop).toBe(nodeKey(opAt(2, memory)));
    expect((await layOut(boxed)).labels.map((l) => l.text)).toEqual(['next iteration']);
  });
});
