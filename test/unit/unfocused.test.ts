import { describe, expect, it } from 'vitest';
import {
  applicableActions,
  expandLevels,
  expandProducers,
  focusHere,
  focusOfTarget,
  hideNode,
  resetView,
  targetAt,
  traceOptions,
} from '../../src/core/nav/actions';
import { nodeKey } from '../../src/core/nav/dataflow';
import { nodeTint } from '../../src/core/nav/nodeTint';
import { initialState, sameState, visibleNodes } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { layoutView } from '../../src/core/nav/viewLines';
import { buildGraph } from '../../src/core/ssa/graph';

const TEXT = [
  'func.func @f(%a: f32) -> f32 {', // 0
  '  %0 = arith.negf %a : f32', // 1
  '  %1 = arith.addf %0, %0 : f32', // 2
  '  return %1 : f32', // 3
  '}', // 4
];
const graph = buildGraph(TEXT.join('\n'));
const none = initialState(graph, undefined);
const at = (line: number, column: number) => targetAt(graph, line, column)!;

describe('a view without a focus', () => {
  it('shows no node as reached, and marks nothing', () => {
    expect(visibleNodes(graph, none).size).toBe(0);
    expect(nodeTint(graph, none, at(1, 3).node).role).toBe('plain');
    // All lines are gaps: folded only when the view is collapsed.
    expect(layoutView(graph, none).rendered.gaps).toHaveLength(1);
    expect(sameState(none, initialState(graph, undefined))).toBe(true);
  });

  it('offers only Focus Here, and every other action leaves it as it is', () => {
    const target = at(1, 3);
    expect(applicableActions(graph, none, target)).toMatchObject({
      notFocus: true,
      expandProducers: false,
      expandConsumers: false,
      openRegion: false,
    });
    expect(expandProducers(graph, none, target)).toBe(none);
    expect(expandLevels(graph, none, target.node, 'consumers', 'all')).toBe(none);
    expect(hideNode(graph, none, target)).toBe(none);
    expect(resetView(graph, none)).toBe(none);
    expect(traceOptions(graph, none, target.node, false)).toEqual({ kind: 'none' });
  });

  it('gets its first focus from Focus Here, expanded both ways', () => {
    const focused = focusHere(graph, none, focusOfTarget(graph, at(2, 3)));
    expect(focused.focus?.value?.name).toBe('%1');
    expect([...visibleNodes(graph, focused).keys()]).toContain(nodeKey(at(1, 3).node));
    expect(sameState(focused, none)).toBe(false);
  });

  it('stays without a focus through a source edit', () => {
    const edited = buildGraph(['// edited', ...TEXT].join('\n'));
    expect(rebaseState(graph, edited, none)?.focus).toBeUndefined();
  });
});
