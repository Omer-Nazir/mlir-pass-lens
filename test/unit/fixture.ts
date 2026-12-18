import type { Node } from '../../src/core/nav/dataflow';
import type { SsaGraph, Value } from '../../src/core/ssa/graph';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FIXTURES = join(__dirname, '../fixtures');

export function fixtureBytes(relativePath: string): Uint8Array {
  return readFileSync(join(FIXTURES, relativePath));
}

/** The op node starting at a line of the graph's text. */
export const opAt = (graph: SsaGraph, line: number): Node => ({
  kind: 'op',
  op: graph.structure.ops.find((o) => o.startLine === line)!,
});

export const valueNamed = (graph: SsaGraph, name: string): Value =>
  graph.values.find((v) => v.name === name)!;
