import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import {
  canOpenRegion,
  closeRegion,
  collapseConsumers,
  collapseOperand,
  collapseProducers,
  expandLevels,
  focusHere,
  focusOfTarget,
  hideNode,
  openRegion,
  pinNode,
  pinsAlone,
  type Target,
  targetAt,
  toggleWay,
  unfocus,
  unpinNode,
  wholeGraph,
} from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeLabel } from '../../src/core/nav/dataflow';
import { flashNodes } from '../../src/core/nav/flash';
import { initialState, type NavState, sameState, visibleNodes } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { enclosingOps } from '../../src/core/nav/regions';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const WAYS = ['producers', 'consumers'] as const;
const target = (node: Node): Target => ({ node, value: undefined, operand: undefined });
const keys = (graph: SsaGraph, state: NavState) => [...visibleNodes(graph, state).keys()].sort();

function on(graph: SsaGraph) {
  const nodes: Node[] = [
    ...graph.structure.ops.map((op): Node => ({ kind: 'op', op })),
    ...[...graph.blockArguments.values()]
      .flat()
      .map((value): Node => ({ kind: 'argument', value })),
  ];
  const start = (node: Node) => initialState(graph, focusOfTarget(graph, target(node)));
  const refocus = (state: NavState, node: Node) =>
    pinsAlone(graph, state, focusHere(graph, state, focusOfTarget(graph, target(node))));
  /** A node in focus with nothing expanded. */
  const bare = (node: Node): NavState => ({ ...start(node), points: new Map() });
  const toggle = (state: NavState, node: Node, way: (typeof WAYS)[number]) =>
    pinsAlone(graph, state, toggleWay(graph, state, node, way));
  /** Collapses a way that can be: an op with no producers has no arrow for them. */
  const collapse = (state: NavState, node: Node, way: (typeof WAYS)[number]) => {
    const act = way === 'producers' ? collapseProducers : collapseConsumers;
    return pinsAlone(graph, state, act(graph, state, target(node)));
  };
  return { graph, nodes, start, bare, refocus, toggle, collapse };
}

const FIXTURES = ['chain', 'generic', 'loop', 'memory', 'trace'].map(
  (name) => [name, on(buildGraph(fixtureBytes(`nav/${name}.mlir`).toString()))] as const,
);

/** Each node in focus with everything expanded, as is and with each shown region open. */
function* views({ graph, nodes, start }: ReturnType<typeof on>): Generator<[string, NavState]> {
  for (const from of nodes) {
    let state = start(from);
    for (const way of WAYS) state = expandLevels(graph, state, from, way, 'all');
    const name = nodeLabel(graph, from);
    yield [name, state];
    let open = state;
    for (const node of visibleNodes(graph, state).values())
      if (canOpenRegion(graph, open, node)) open = openRegion(graph, open, target(node));
    if (open !== state) yield [`${name}, regions open`, open];
  }
}

describe.each(FIXTURES)('every earlier focus, then every other (%s)', (_, fixture) => {
  const { graph, bare, refocus, collapse, toggle } = fixture;

  it('keeps what was shown, and collapses to the new focus alone', () => {
    for (const [name, state] of views(fixture))
      for (const focus of visibleNodes(graph, state).values()) {
        const at = `${name} > ${nodeLabel(graph, focus)}`;
        const moved = refocus(state, focus);
        expect(keys(graph, moved), at).toEqual(expect.arrayContaining(keys(graph, state)));
        // Its own open region stays: only Close Region closes it.
        const own = focus.kind === 'op' && state.opened.has(nodeKey(focus));
        const alone = own
          ? keys(graph, openRegion(graph, bare(focus), target(focus)))
          : [nodeKey(focus)];
        for (const [first, second] of [WAYS, [...WAYS].reverse()] as const) {
          const half = collapse(moved, focus, first!);
          expect(keys(graph, collapse(half, focus, second!)), `${at}, ${first} first`).toEqual(
            expect.arrayContaining(alone),
          );
          if (!own) expect(keys(graph, collapse(half, focus, second!)), at).toHaveLength(1);
          // Expanding again brings back what collapsing took, and the next collapse takes it again.
          if (half === moved) continue;
          const again = toggle(half, focus, first!);
          expect(keys(graph, collapse(again, focus, first!)), at).toEqual(keys(graph, half));
        }
      }
  });

  it('makes no difference to what collapses that an op was pinned meanwhile', () => {
    for (const [name, state] of views(fixture)) {
      const shown = [...visibleNodes(graph, state).values()];
      // Every third node as the focus, and as the pinned one.
      const pins = shown
        .filter((_, i) => i % 3 === 1)
        .map((pin) => [pin, pinNode(graph, state, target(pin))] as const);
      shown
        .filter((_, i) => i % 3 === 0)
        .forEach((focus, nth) => {
          // Without a pin the steps depend on the focus alone, so they are taken once for all pins.
          const plain = WAYS.reduce<NavState[]>(
            (steps, way) => [...steps, collapse(steps.at(-1)!, focus, way)],
            [refocus(state, focus)],
          ).map((step) => keys(graph, step));
          // Pins differ by node kind and by which collapse, if any, takes them. Each focus meets one
          // pin of every such kind, the next focus the next one: all pairs take too long.
          const kinds = new Map<string, (typeof pins)[number][]>();
          for (const entry of pins) {
            const [pin] = entry;
            const kind = `${pin.kind} ${plain.findIndex((step) => !step.includes(nodeKey(pin)))}`;
            kinds.set(kind, [...(kinds.get(kind) ?? []), entry]);
          }
          for (const [pin, pinnedState] of [...kinds.values()].map((of) => of[nth % of.length]!)) {
            const at = `${name} > ${nodeLabel(graph, focus)}, ${nodeLabel(graph, pin)} pinned`;
            let pinned = refocus(pinnedState, focus);
            expect(keys(graph, pinned), at).toEqual(plain[0]);
            WAYS.forEach((way, i) => {
              pinned = collapse(pinned, focus, way);
              expect(keys(graph, pinned), `${at}, ${way}`).toEqual(
                [...new Set([...plain[i + 1]!, nodeKey(pin)])].sort(),
              );
              const unpinned = unpinNode(pinned, target(pin));
              expect(keys(graph, unpinned), `${at}, ${way}, unpinned`).toEqual(plain[i + 1]);
            });
          }
        });
    }
  });

  it('shows the same after Unfocus, where any node collapses and hides', () => {
    for (const [name, state] of views(fixture)) {
      const none = unfocus(graph, state);
      const shown = keys(graph, state);
      expect(none.focus).toBeUndefined();
      expect(keys(graph, none), name).toEqual(shown);
      for (const node of visibleNodes(graph, none).values()) {
        const at = `${name}, ${nodeLabel(graph, node)}`;
        expect(keys(graph, refocus(none, node)), at).toEqual(expect.arrayContaining(shown));
        const within = (n: Node) =>
          node.kind === 'op' && (n === node || enclosingOps(n).includes(node.op));
        const others = [...visibleNodes(graph, none)].filter(
          ([key, n]) => key !== nodeKey(node) && !within(n),
        );
        expect(keys(graph, hideNode(graph, none, target(node))), `${at} hidden`).toEqual(
          others.map(([key]) => key).sort(),
        );
      }
    }
  });

  it('is the same view after a window reload and a source edit', () => {
    const edited = buildGraph(['// edited', ...graph.structure.scanned.lines].join('\n'));
    for (const [name, state] of views(fixture))
      for (const focus of [...visibleNodes(graph, state).values()].slice(0, 4)) {
        const moved = refocus(state, focus);
        const saved: unknown = JSON.parse(JSON.stringify(saveState(graph, moved)));
        expect(sameState(loadState(graph, saved)!, moved), name).toBe(true);
        expect(visibleNodes(edited, rebaseState(graph, edited, moved)!).size, name).toBe(
          visibleNodes(graph, moved).size,
        );
      }
  });
});

describe('in nested and while loops', () => {
  const loop = FIXTURES.find(([name]) => name === 'loop')![1];
  const { graph, start, refocus, toggle } = loop;
  const op = (text: string): Node & { kind: 'op' } => {
    const line = graph.structure.scanned.lines.findIndex((l) => l.includes(text));
    return { kind: 'op', op: graph.structure.ops.find((o) => o.startLine === line)! };
  };
  const [scfFor, add, scfWhile] = [op('%r:2 ='), op('%out ='), op('%w =')];
  const has = (state: NavState, node: Node) => visibleNodes(graph, state).has(nodeKey(node));

  it('collapses the branch an earlier focus showed, after an op in it was pinned and unpinned', () => {
    // scf.for in focus and open, an op in it pinned; then the while loop in focus.
    let state = expandLevels(graph, start(scfFor), scfFor, 'consumers', 'all');
    const inLoop = target(op('%next ='));
    state = pinNode(graph, openRegion(graph, state, target(scfFor)), inLoop);
    state = toggle(refocus(state, scfWhile), scfWhile, 'producers');
    expect([has(state, inLoop.node), has(state, scfFor), has(state, add)]).toEqual([
      true,
      false,
      false,
    ]);
    state = unpinNode(state, inLoop);
    expect(has(state, inLoop.node)).toBe(false);
    state = toggle(state, scfWhile, 'producers');
    expect([has(state, scfFor), has(state, add)]).toEqual([true, true]);
    state = toggle(state, scfWhile, 'producers');
    expect([has(state, scfFor), has(state, add)]).toEqual([false, false]);
  });

  it('shows the arrow on the way to the earlier focus as expanded, and collapses there', () => {
    const state = refocus(expandLevels(graph, start(scfFor), scfFor, 'consumers', 2), scfWhile);
    const arrow = graphModel(graph, state).nodes.find((n) => n.id === nodeKey(add))!;
    expect(arrow.expanded).toContain('producers');
    const collapsed = toggle(state, add, 'producers');
    expect([has(collapsed, add), has(collapsed, scfFor)]).toEqual([true, false]);
  });

  it('hides the earlier focus with the op that leads to it', () => {
    const state = refocus(expandLevels(graph, start(scfFor), scfFor, 'consumers', 2), scfWhile);
    expect(has(hideNode(graph, state, target(add)), scfFor)).toBe(false);
  });

  it('does not bring back a closed region through the op that was in focus there', () => {
    const inner = op('%next =');
    const expanded = expandLevels(graph, start(inner), inner, 'consumers', 'all');
    const open = openRegion(graph, refocus(expanded, scfWhile), target(scfFor));
    const closed = closeRegion(graph, open, target(scfFor));
    expect([has(closed, inner), has(closed, scfFor)]).toEqual([false, true]);
  });

  it('collapses an operand with the earlier focus behind it', () => {
    const state = refocus(expandLevels(graph, start(scfFor), scfFor, 'consumers', 2), add);
    const line = add.op.startLine;
    const column = graph.structure.scanned.lines[line]!.indexOf('%r#0');
    const only = {
      ...state,
      points: new Map([...state.points].filter(([, p]) => p.kind === 'link')),
    };
    expect(sameState(collapseOperand(graph, only, targetAt(graph, line, column)!), only)).toBe(
      true,
    );
  });

  it('flashes nothing for what the new focus only keeps', () => {
    const state = expandLevels(graph, start(scfFor), scfFor, 'consumers', 'all');
    const init = [...visibleNodes(graph, state).values()].find(
      (n) => nodeLabel(graph, n) === '%init',
    )!;
    expect(flashNodes(graph, state, refocus(state, scfWhile)).has(nodeKey(init))).toBe(false);
  });

  it('leaves the whole graph whole on Unfocus, and only then', () => {
    expect(unfocus(graph, wholeGraph(graph, start(add))).whole).toBe(true);
    expect(unfocus(graph, start(add)).whole).toBe(false);
  });
});
