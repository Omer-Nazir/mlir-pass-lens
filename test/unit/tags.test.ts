import { describe, expect, it } from 'vitest';
import { graphModel } from '../../src/core/graph/graphModel';
import { focusOfTarget, hideNode, resetView, type Target } from '../../src/core/nav/actions';
import { type Node, nodeKey, nodeOfValue } from '../../src/core/nav/dataflow';
import { initialState, type NavState, sameState } from '../../src/core/nav/navState';
import { rebaseState } from '../../src/core/nav/rebase';
import { loadState, saveState } from '../../src/core/nav/savedState';
import { addTags, cleanTags, parseTags, setTags } from '../../src/core/nav/tags';
import { buildGraph, type SsaGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const TEXT = new TextDecoder().decode(fixtureBytes('nav/loop.mlir'));
const graph = buildGraph(TEXT);

const target = (node: Node): Target => ({ node, value: undefined, operand: undefined });

/** The op defining a result of this name, in `on`. */
function op(name: string, on: SsaGraph = graph): Node {
  return {
    kind: 'op',
    op: on.structure.ops.find((o) =>
      on.info[o.id]!.results.some((r) => r.name === name || r.name === `${name}#0`),
    )!,
  };
}

const argument = (name: string, on: SsaGraph = graph): Node =>
  nodeOfValue(on.values.find((v) => v.name === name)!);

const tagsOf = (state: NavState | undefined, node: Node) => state?.tags.get(nodeKey(node))?.tags;

const start = initialState(graph, focusOfTarget(graph, target(op('%next'))));

describe('parseTags', () => {
  it('splits at commas, trims, and drops empty and repeated tags', () => {
    expect(parseTags(' check, bug 12 ,, check,  ')).toEqual(['check', 'bug 12']);
    expect(parseTags('')).toEqual([]);
    expect(parseTags('slow? check after LICM')).toEqual(['slow? check after LICM']);
  });

  it('keeps only strings from anything else', () => {
    expect(cleanTags(['a', 3, null, ' b ', 'a', {}])).toEqual(['a', 'b']);
  });
});

describe('tags on a view', () => {
  it('are none until the user adds one', () => {
    expect(start.tags.size).toBe(0);
  });

  it('are added after the ones a node has, each once', () => {
    const once = addTags(start, op('%next'), ['check']);
    const twice = addTags(once, op('%next'), ['bug 12', 'check']);
    expect(tagsOf(twice, op('%next'))).toEqual(['check', 'bug 12']);
    expect(addTags(twice, op('%next'), ['check'])).toBe(twice);
  });

  it('are replaced by an edit, and an empty one takes them all away', () => {
    const tagged = addTags(start, op('%next'), ['check', 'bug 12']);
    const edited = setTags(tagged, op('%next'), ['bug 12', 'see pass 14']);
    expect(tagsOf(edited, op('%next'))).toEqual(['bug 12', 'see pass 14']);
    const cleared = setTags(edited, op('%next'), []);
    expect(cleared.tags.size).toBe(0);
    expect(setTags(start, op('%next'), [])).toBe(start);
  });

  it('change the state, so a tag can be undone', () => {
    const tagged = addTags(start, op('%next'), ['check']);
    expect(sameState(tagged, start)).toBe(false);
    expect(sameState(setTags(tagged, op('%next'), ['other']), tagged)).toBe(false);
    // The order the user gave is theirs.
    const two = setTags(start, op('%next'), ['a', 'b']);
    expect(sameState(setTags(start, op('%next'), ['b', 'a']), two)).toBe(false);
    expect(sameState(setTags(start, op('%next'), ['a', 'b']), two)).toBe(true);
  });

  it('stay on a node that is hidden, and through Reset View', () => {
    const tagged = addTags(start, op('%m'), ['input']);
    expect(tagsOf(hideNode(graph, tagged, target(op('%m'))), op('%m'))).toEqual(['input']);
    expect(tagsOf(resetView(graph, tagged), op('%m'))).toEqual(['input']);
  });
});

describe('tags in the graph', () => {
  it('go to the node they are on, in their order; other nodes have none', () => {
    const tagged = addTags(start, op('%next'), ['check', 'bug 12']);
    const nodes = graphModel(graph, tagged).nodes;
    const next = nodes.find((n) => n.id === nodeKey(op('%next')))!;
    expect(next.tags).toEqual(['check', 'bug 12']);
    expect(nodes.filter((n) => n.tags.length > 0)).toEqual([next]);
  });
});

describe('saved tags', () => {
  const tagged = [
    (s: NavState) => addTags(s, op('%next'), ['check', 'bug 12', 'see pass 14']),
    (s: NavState) => addTags(s, op('%r'), ['hot loop']),
    (s: NavState) => addTags(s, argument('%x'), ['input']),
  ].reduce((state, tag) => tag(state), start);

  it('outlive a window reload', () => {
    const json = JSON.stringify(saveState(graph, tagged));
    const loaded = loadState(buildGraph(TEXT), JSON.parse(json));
    expect(loaded).toBeDefined();
    expect(JSON.stringify(saveState(graph, loadState(graph, JSON.parse(json))!))).toBe(json);
    expect(sameState(loadState(graph, JSON.parse(json))!, tagged)).toBe(true);
    expect(loaded!.tags.size).toBe(3);
  });

  it('are left out of a view with none, and missing from an older save', () => {
    const saved = saveState(graph, start);
    expect('tags' in saved).toBe(false);
    expect(loadState(graph, saved)?.tags.size).toBe(0);
  });

  it('drop what is not a tag, and nodes that are gone', () => {
    const saved = {
      ...saveState(graph, tagged),
      tags: [
        { node: { op: 'no such op' }, tags: ['x'] },
        { node: saveState(graph, tagged).focus!.node, tags: [' a ', 7, ''] },
        { node: saveState(graph, tagged).focus!.node },
        'junk',
      ],
    };
    const loaded = loadState(graph, saved);
    expect(loaded?.tags.size).toBe(1);
    expect(tagsOf(loaded, op('%next'))).toEqual(['a']);
  });

  it('outlive a source edit, on the same ops', () => {
    const edited = buildGraph(['// edited', TEXT].join('\n'));
    const moved = rebaseState(graph, edited, tagged);
    expect(tagsOf(moved, op('%next', edited))).toEqual(['check', 'bug 12', 'see pass 14']);
    expect(tagsOf(moved, op('%r', edited))).toEqual(['hot loop']);
    expect(tagsOf(moved, argument('%x', edited))).toEqual(['input']);
  });
});
