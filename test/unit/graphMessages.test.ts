import { describe, expect, it } from 'vitest';
import {
  parseFromWebview,
  parseSavedGraph,
  parseToWebview,
} from '../../src/core/graph/graphMessages';
import type { GraphModel } from '../../src/core/graph/graphModel';

const MODEL: GraphModel = {
  nodes: [
    {
      id: 'op:1',
      kind: 'op',
      label: '%0 = arith.negf',
      ways: ['producers'],
      expanded: [],
      region: undefined,
      subRegions: [],
      focus: true,
      tint: { role: 'focus', level: undefined },
      loopLevels: undefined,
      traced: false,
      pinned: false,
      hidden: false,
      coFocus: false,
      tags: [],
      summary: '%0 = arith.negf %a : f32',
      types: [{ name: '%0', type: 'f32' }],
      line: 1,
      parent: undefined,
      box: undefined,
      section: undefined,
      sections: undefined,
      modifies: [],
      operandGroups: undefined,
      argumentGroup: undefined,
    },
  ],
  hidden: { shown: false, count: 0 },
  boxes: [
    {
      id: 'op:0',
      label: 'func.func',
      summary: 'func.func @f(%a: f32)',
      types: [],
      box: undefined,
      section: undefined,
      sections: undefined,
      operandGroups: undefined,
    },
  ],
  edges: [
    {
      source: 'arg:0',
      target: 'op:1',
      kind: 'use',
      value: '%a',
      operand: undefined,
      bound: undefined,
      as: undefined,
      section: undefined,
      loop: undefined,
    },
  ],
};

const SELECTION = { id: 'op:3', direct: false };

describe('graph messages', () => {
  it('accepts a model to show, also after a JSON round trip that drops undefined fields', () => {
    expect(
      parseToWebview({ type: 'show', model: MODEL, selection: SELECTION, insAndOuts: 'free' }),
    ).toEqual({ type: 'show', model: MODEL, selection: SELECTION, insAndOuts: 'free' });
    // Without a known way to place ins and outs, the default one.
    for (const insAndOuts of [undefined, 'sideways', 3])
      expect(
        parseToWebview({ type: 'show', model: MODEL, selection: SELECTION, insAndOuts }),
      ).toMatchObject({ insAndOuts: 'grouped' });
    const json: unknown = JSON.parse(
      JSON.stringify({ type: 'show', model: MODEL, selection: SELECTION }),
    );
    expect(parseToWebview(json)?.type).toBe('show');
  });

  it('drops a model whose boxes or their place in others are malformed', () => {
    const show = (model: unknown) => parseToWebview({ type: 'show', model, selection: SELECTION });
    const [box] = MODEL.boxes;
    expect(show({ ...MODEL, boxes: [{ ...box, box: 'op:4', section: 1 }] })).toBeDefined();
    expect(show({ ...MODEL, boxes: undefined })).toBeUndefined();
    expect(show({ ...MODEL, boxes: [{ ...box, label: 3 }] })).toBeUndefined();
    expect(show({ ...MODEL, nodes: [{ ...MODEL.nodes[0], box: 4 }] })).toBeUndefined();
    // A node's tags are the user's text: a list of strings, and nothing else.
    const tagged = { ...MODEL, nodes: [{ ...MODEL.nodes[0]!, tags: ['check', 'bug 12'] }] };
    expect(show(tagged)?.type).toBe('show');
    expect(show({ ...MODEL, nodes: [{ ...MODEL.nodes[0], tags: undefined }] })).toBeUndefined();
    expect(show({ ...MODEL, nodes: [{ ...MODEL.nodes[0], tags: ['a', 2] }] })).toBeUndefined();
  });

  it('drops a model without what it says about hidden nodes', () => {
    const show = (model: unknown) => parseToWebview({ type: 'show', model, selection: SELECTION });
    const hiddenNode = { ...MODEL, nodes: [{ ...MODEL.nodes[0]!, hidden: true }] };
    expect(show({ ...hiddenNode, hidden: { shown: true, count: 1 } })?.type).toBe('show');
    expect(show({ ...MODEL, nodes: [{ ...MODEL.nodes[0], hidden: undefined }] })).toBeUndefined();
    expect(show({ ...MODEL, hidden: undefined })).toBeUndefined();
    expect(show({ ...MODEL, hidden: { shown: true, count: -1 } })).toBeUndefined();
    expect(show({ ...MODEL, hidden: { shown: 'yes', count: 1 } })).toBeUndefined();
  });

  it('accepts the ins and outs of an op and of an argument, and nothing malformed', () => {
    const show = (model: unknown) => parseToWebview({ type: 'show', model, selection: SELECTION });
    const [node] = MODEL.nodes;
    const [box] = MODEL.boxes;
    const operandGroups = { ins: ['%a'], outs: ['%b'], other: [] };
    expect(show({ ...MODEL, nodes: [{ ...node, operandGroups }] })).toBeDefined();
    expect(show({ ...MODEL, boxes: [{ ...box, operandGroups }] })).toBeDefined();
    expect(show({ ...MODEL, nodes: [{ ...node, argumentGroup: 'outs' }] })).toBeDefined();
    expect(show({ ...MODEL, nodes: [{ ...node, argumentGroup: 'in' }] })).toBeUndefined();
    const broken = { ...operandGroups, outs: [3] };
    expect(show({ ...MODEL, nodes: [{ ...node, operandGroups: broken }] })).toBeUndefined();
    expect(show({ ...MODEL, boxes: [{ ...box, operandGroups: { ins: [] } }] })).toBeUndefined();
  });

  it('accepts an edge that is a start, step or end of a loop', () => {
    const edge = { ...MODEL.edges[0]!, bound: { role: 'step' as const, variable: 'arg:4' } };
    const model = { ...MODEL, edges: [edge] };
    expect(parseToWebview({ type: 'show', model, selection: SELECTION })).toMatchObject({ model });
  });

  it('accepts a selection, of no node where there is no focus', () => {
    const message = { type: 'selection', selection: SELECTION };
    expect(parseToWebview(message)).toEqual(message);
    expect(parseToWebview({ type: 'selection', selection: { direct: false } })).toBeDefined();
    expect(parseToWebview({ type: 'selection', selection: { id: 'op:3' } })).toBeUndefined();
    expect(parseToWebview({ type: 'selection' })).toBeUndefined();
    expect(parseToWebview({ type: 'show', model: MODEL })).toBeUndefined();
  });

  it('accepts a request for an export and a size warning', () => {
    const request = { target: 'copy', background: 'transparent' };
    expect(parseToWebview({ type: 'export', ...request })).toEqual({ type: 'export', ...request });
    expect(parseToWebview({ type: 'export' })).toBeUndefined();
    expect(parseToWebview({ type: 'export', ...request, target: 'jpg' })).toBeUndefined();
    expect(parseToWebview({ type: 'export', ...request, background: 'red' })).toBeUndefined();
    const tooLarge = { type: 'tooLarge', nodes: 2980, limit: 1000, hasFocus: true };
    expect(parseToWebview(tooLarge)).toEqual(tooLarge);
    expect(parseToWebview({ type: 'tooLarge', nodes: -1, limit: 1000 })).toBeUndefined();
    expect(parseToWebview({ type: 'tooLarge', nodes: '2980', limit: 1000 })).toBeUndefined();
  });

  it('accepts another view by its URI, and nothing malformed', () => {
    const newView = { type: 'newView', view: 'mlir-pass-lens-nav:/23/%2517.mlir' };
    expect(parseToWebview(newView)).toEqual(newView);
    for (const view of [undefined, '', 23, { path: '/23' }])
      expect(parseToWebview({ type: 'newView', view })).toBeUndefined();
  });

  it('ignores malformed messages without throwing', () => {
    const node = MODEL.nodes[0]!;
    for (const bad of [
      undefined,
      null,
      'show',
      [],
      { type: 'show' },
      { type: 'other', model: MODEL },
      { type: 'show', model: { nodes: {}, edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, focus: 'yes' }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, tint: undefined }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, loopLevels: { producer: 1 } }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, tint: { role: 'blue' } }], edges: [] } },
      {
        type: 'show',
        model: { nodes: [{ ...node, tint: { role: 'loop', level: 1, steps: ['1'] } }], edges: [] },
      },
      { type: 'show', model: { nodes: [{ ...node, types: [{ name: 1 }] }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, ways: ['sideways'] }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, expanded: 'producers' }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, region: 'ajar' }], edges: [] } },
      { type: 'show', model: { nodes: [], edges: [{ source: 'a', target: 'b', kind: 'x' }] } },
      {
        type: 'show',
        model: { nodes: [], edges: [{ ...MODEL.edges[0], bound: { role: 'init' } }] },
      },
    ]) {
      expect(parseToWebview(bad)).toBeUndefined();
      if (typeof bad === 'object' && bad && 'model' in bad)
        expect(parseToWebview({ ...bad, selection: SELECTION })).toBeUndefined();
    }
  });

  it('accepts ready, node clicks, draw anyway and the SVG from the webview and nothing else', () => {
    expect(parseFromWebview({ type: 'ready' })).toEqual({ type: 'ready' });
    const click = { type: 'showCode', id: 'op:3' };
    expect(parseFromWebview(click)).toEqual(click);
    expect(parseFromWebview({ type: 'showCode', id: 3 })).toBeUndefined();
    const probe = { type: 'probe', selection: SELECTION };
    expect(parseFromWebview(probe)).toEqual(probe);
    // Without a focus, a cleared probe leaves the colours about no node.
    expect(parseFromWebview({ type: 'probe', selection: { direct: false } })).toBeDefined();
    expect(parseFromWebview({ type: 'probe', selection: { id: 'op:3' } })).toBeUndefined();
    expect(parseFromWebview({ type: 'probe' })).toBeUndefined();
    const pin = { type: 'act', id: 'op:3', action: 'pin' };
    expect(parseFromWebview(pin)).toEqual(pin);
    const unfocus = { type: 'view', action: 'unfocus' };
    expect(parseFromWebview(unfocus)).toEqual(unfocus);
    for (const action of [
      'showOnlyFocus',
      'showOnlyProducersAndConsumers',
      'showHiddenNodes',
      'hideHiddenNodes',
      'unhideAll',
      'collapseRegions',
      'collapseAllRegions',
      'expandRegions',
      'expandAllRegions',
    ]) {
      const message = { type: 'view', action };
      expect(parseFromWebview(message)).toEqual(message);
    }
    for (const action of [
      'unhide',
      'showOnlyThis',
      'collapseSubRegions',
      'collapseAllSubRegions',
      'expandSubRegions',
      'expandAllSubRegions',
    ]) {
      const message = { type: 'act', id: 'op:3', action };
      expect(parseFromWebview(message)).toEqual(message);
    }
    expect(parseFromWebview({ type: 'view', action: 'hide' })).toBeUndefined();
    const request = { target: 'svg', background: 'light' };
    const exported = { type: 'exported', ...request, data: '<svg/>' };
    expect(parseFromWebview(exported)).toEqual(exported);
    expect(parseFromWebview({ type: 'exported', ...request })).toBeUndefined();
    expect(parseFromWebview({ ...exported, target: 'gif' })).toBeUndefined();
    expect(parseFromWebview({ ...exported, background: undefined })).toBeUndefined();
    const failed = { type: 'exportFailed', ...request, reason: 'no canvas' };
    expect(parseFromWebview(failed)).toEqual(failed);
    expect(parseFromWebview({ type: 'exportFailed', ...request })).toBeUndefined();
    expect(parseFromWebview({ type: 'drawAnyway' })).toEqual({ type: 'drawAnyway' });
    expect(parseFromWebview({ type: 'show', model: MODEL, selection: SELECTION })).toBeUndefined();
    expect(parseFromWebview(42)).toBeUndefined();
  });

  it('accepts badge toggles, menu actions and levels on a node, and nothing malformed', () => {
    expect(parseFromWebview({ type: 'toggle', id: 'op:3', way: 'consumers' })).toEqual({
      type: 'toggle',
      id: 'op:3',
      way: 'consumers',
    });
    expect(parseFromWebview({ type: 'act', id: 'op:3', action: 'openRegion' })).toEqual({
      type: 'act',
      id: 'op:3',
      action: 'openRegion',
    });
    for (const levels of [3, 'all', 'custom'] as const) {
      expect(parseFromWebview({ type: 'levels', id: 'op:3', way: 'producers', levels })).toEqual({
        type: 'levels',
        id: 'op:3',
        way: 'producers',
        levels,
      });
    }
    for (const bad of [
      { type: 'toggle', id: 'op:3', way: 'up' },
      { type: 'toggle', way: 'producers' },
      { type: 'act', id: 'op:3', action: 'delete' },
      { type: 'levels', id: 'op:3', way: 'producers', levels: 0 },
      { type: 'levels', id: 'op:3', way: 'producers', levels: 2.5 },
      { type: 'levels', id: 'op:3', way: 'producers', levels: 'many' },
    ]) {
      expect(parseFromWebview(bad)).toBeUndefined();
    }
  });

  it('accepts an action on several nodes, and nothing malformed', () => {
    for (const action of ['hide', 'pin', 'unpin']) {
      const message = { type: 'actOnAll', ids: ['op:3', 'arg:1'], action };
      expect(parseFromWebview(message)).toEqual(message);
    }
    for (const bad of [
      { type: 'actOnAll', ids: ['op:3'], action: 'focusHere' },
      { type: 'actOnAll', ids: ['op:3', 4], action: 'hide' },
      { type: 'actOnAll', ids: 'op:3', action: 'hide' },
      { type: 'actOnAll', action: 'hide' },
    ])
      expect(parseFromWebview(bad)).toBeUndefined();
  });

  it('accepts code to show or none, and nothing malformed', () => {
    const hints = [{ line: 0, column: 4, text: '← %3' }];
    const code = { id: 'op:1', code: '%0 = arith.negf %a : f32', hints, omitted: 0, aliases: '' };
    expect(parseToWebview({ type: 'code', code })).toEqual({ type: 'code', code });
    expect(parseToWebview({ type: 'code' })).toEqual({ type: 'code', code: undefined });
    expect(parseToWebview({ type: 'code', code: { ...code, omitted: -1 } })).toBeUndefined();
    expect(parseToWebview({ type: 'code', code: 'text' })).toBeUndefined();
    for (const broken of [undefined, [{ line: 0, column: -1, text: '' }], [{ line: 0, column: 0 }]])
      expect(parseToWebview({ type: 'code', code: { ...code, hints: broken } })).toBeUndefined();
  });

  const COLORS = {
    code: { styles: [{ foreground: '#79c0ff' }], lines: [[{ text: '%0', style: 0 }]] },
    aliases: { styles: [], lines: [[]] },
  };

  it('accepts code with its colours, and shows it plain when they are malformed', () => {
    const code = { id: 'op:1', code: '%0', hints: [], omitted: 0, aliases: '' };
    expect(parseToWebview({ type: 'code', code, colors: COLORS })).toEqual({
      type: 'code',
      code,
      colors: COLORS,
    });
    const broken = { ...COLORS, code: { styles: [], lines: [[{ text: '%0', style: 0 }]] } };
    expect(parseToWebview({ type: 'code', code, colors: broken })).toEqual({ type: 'code', code });
  });

  it('accepts new colours for a node, and nothing malformed', () => {
    expect(parseToWebview({ type: 'recolor', id: 'op:1', colors: COLORS })).toEqual({
      type: 'recolor',
      id: 'op:1',
      colors: COLORS,
    });
    expect(parseToWebview({ type: 'recolor', id: 'op:1', colors: {} })).toBeUndefined();
    expect(parseToWebview({ type: 'recolor', colors: COLORS })).toBeUndefined();
  });
});

describe('parseSavedGraph', () => {
  it('keeps the view and whether code wraps, which it does not unless saved so', () => {
    expect(parseSavedGraph({ view: 'nav:/1', wrapCode: true })).toEqual({
      view: 'nav:/1',
      wrapCode: true,
    });
    expect(parseSavedGraph({ view: 'nav:/1' })).toEqual({ view: 'nav:/1', wrapCode: false });
    expect(parseSavedGraph({ wrapCode: true })).toBeUndefined();
    expect(parseSavedGraph(undefined)).toBeUndefined();
  });
});
