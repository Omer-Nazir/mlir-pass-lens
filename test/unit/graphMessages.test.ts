import { describe, expect, it } from 'vitest';
import { parseFromWebview, parseToWebview } from '../../src/core/graph/graphMessages';
import type { GraphModel } from '../../src/core/graph/graphModel';

const MODEL: GraphModel = {
  nodes: [
    {
      id: 'op:1',
      kind: 'op',
      label: '%0 = arith.negf',
      role: 'focus',
      level: undefined,
      chainEnd: false,
      expanded: false,
      focus: true,
      traced: false,
      summary: '%0 = arith.negf %a : f32',
      types: [{ name: '%0', type: 'f32' }],
      line: 1,
      parent: undefined,
    },
  ],
  edges: [{ source: 'arg:0', target: 'op:1', kind: 'use', value: '%a' }],
};

describe('graph messages', () => {
  it('accepts a model to show, also after a JSON round trip that drops undefined fields', () => {
    expect(parseToWebview({ type: 'show', model: MODEL })).toEqual({ type: 'show', model: MODEL });
    const json: unknown = JSON.parse(JSON.stringify({ type: 'show', model: MODEL }));
    expect(parseToWebview(json)?.type).toBe('show');
  });

  it('accepts a request for the SVG and a size warning', () => {
    expect(parseToWebview({ type: 'export' })).toEqual({ type: 'export' });
    expect(parseToWebview({ type: 'tooLarge', nodes: 2980, limit: 1000 })).toEqual({
      type: 'tooLarge',
      nodes: 2980,
      limit: 1000,
    });
    expect(parseToWebview({ type: 'tooLarge', nodes: -1, limit: 1000 })).toBeUndefined();
    expect(parseToWebview({ type: 'tooLarge', nodes: '2980', limit: 1000 })).toBeUndefined();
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
      { type: 'show', model: { nodes: [{ ...node, role: 'boss' }], edges: [] } },
      { type: 'show', model: { nodes: [{ ...node, types: [{ name: 1 }] }], edges: [] } },
      { type: 'show', model: { nodes: [], edges: [{ source: 'a', target: 'b', kind: 'x' }] } },
    ]) {
      expect(parseToWebview(bad)).toBeUndefined();
    }
  });

  it('accepts ready, node clicks, draw anyway and the SVG from the webview and nothing else', () => {
    expect(parseFromWebview({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseFromWebview({ type: 'select', id: 'op:3' })).toEqual({
      type: 'select',
      id: 'op:3',
    });
    expect(parseFromWebview({ type: 'select', id: 3 })).toBeUndefined();
    expect(parseFromWebview({ type: 'exported', svg: '<svg/>' })).toEqual({
      type: 'exported',
      svg: '<svg/>',
    });
    expect(parseFromWebview({ type: 'exported' })).toBeUndefined();
    expect(parseFromWebview({ type: 'drawAnyway' })).toEqual({ type: 'drawAnyway' });
    expect(parseFromWebview({ type: 'show', model: MODEL })).toBeUndefined();
    expect(parseFromWebview(42)).toBeUndefined();
  });
});
