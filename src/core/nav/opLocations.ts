import { OpLocations } from '../dump/opLocation';
import type { SsaGraph } from '../ssa/graph';

const byGraph = new WeakMap<SsaGraph, OpLocations>();

/** The locations of a graph's ops, read once per graph. */
export function locations(graph: SsaGraph): OpLocations {
  let locs = byGraph.get(graph);
  if (!locs) byGraph.set(graph, (locs = new OpLocations(graph.structure.scanned.lines)));
  return locs;
}
