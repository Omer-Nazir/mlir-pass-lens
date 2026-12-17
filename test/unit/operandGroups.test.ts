import { describe, expect, it } from 'vitest';
import { expandLevels, openRegion } from '../../src/core/nav/actions';
import { initialState } from '../../src/core/nav/navState';
import { graphModel } from '../../src/core/graph/graphModel';
import { operandGroups } from '../../src/core/graph/operandGroups';
import { buildGraph } from '../../src/core/ssa/graph';
import { fixtureBytes } from './fixture';

const read = (name: string) => buildGraph(new TextDecoder().decode(fixtureBytes(`nav/${name}`)));

/** The model of everything around the op on `line`, with its region open if it has one. */
function around(name: string, line: number) {
  const graph = read(name);
  const op = graph.structure.ops.find((o) => o.startLine === line)!;
  const node = { kind: 'op' as const, op };
  const target = { node, value: undefined, operand: undefined };
  let state = initialState(graph, target);
  state = expandLevels(graph, state, node, 'producers', 'all');
  state = expandLevels(graph, state, node, 'consumers', 'all');
  return { graph, op, open: graphModel(graph, openRegion(graph, state, target)) };
}

describe('operandGroups', () => {
  it('finds the ins and outs of a generic op, and none for ops without them', () => {
    const graph = read('generic.mlir');
    const groups = graph.structure.ops.map((op) => [op.name, operandGroups(graph, op)]);
    expect(groups).toEqual([
      ['func.func', undefined],
      ['arith.negf', undefined],
      ['linalg.generic', { ins: ['%x'], outs: ['%b'], other: [] }],
      ['arith.addf', undefined],
      ['linalg.yield', undefined],
      ['func.return', undefined],
    ]);
  });

  it('finds them on named ops too, and on a value in both groups', () => {
    const graph = read('named.mlir');
    const groups = Object.fromEntries(
      graph.structure.ops.map((op) => [op.name, operandGroups(graph, op)]),
    );
    expect(groups['linalg.fill']).toEqual({ ins: ['%cst'], outs: ['%e'], other: [] });
    expect(groups['linalg.matmul']).toEqual({ ins: ['%A', '%B'], outs: ['%f'], other: [] });
    expect(groups['linalg.generic']).toEqual({ ins: ['%mm'], outs: ['%mm'], other: [] });
  });

  it('puts operands in neither group in a third, each value once', () => {
    const graph = read('ukernel.mlir');
    const op = graph.structure.ops.find((o) => o.name === 'iree_codegen.ukernel.generic')!;
    expect(operandGroups(graph, op)).toEqual({
      ins: ['%src'],
      outs: ['%dst'],
      other: ['%c8', '%c16', '%c0_i64'],
    });
  });

  it('gives the model the groups of an op, and of the arguments standing for its operands', () => {
    const { open } = around('named.mlir', 5);
    const generic = open.nodes.find((n) => n.label === '%z = linalg.generic')!;
    expect(generic.operandGroups).toEqual({ ins: ['%mm'], outs: ['%mm'], other: [] });
    const args = open.nodes.filter((n) => n.kind === 'argument');
    expect(args.map((n) => [n.label, n.argumentGroup])).toEqual([
      ['%A', undefined],
      ['%B', undefined],
      ['%arg3', 'ins'],
      ['%arg4', 'outs'],
    ]);
    expect(open.nodes.find((n) => n.label === '%s = arith.addf')!.operandGroups).toBeUndefined();
  });
});
