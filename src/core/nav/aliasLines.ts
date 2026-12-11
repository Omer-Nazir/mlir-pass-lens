import type { SsaGraph } from '../ssa/graph';
import { ALIAS_USE } from '../ssa/statements';
import { range } from './nodeLines';

/** The lines of alias definitions that `shown` lines use, including aliases those definitions use. */
export function aliasLines(graph: SsaGraph, shown: Iterable<number>): number[] {
  const { clean, aliases } = graph.structure.scanned;
  if (aliases.length === 0) return [];
  const byName = new Map(aliases.map((a) => [a.name, a]));
  const needed = new Set<string>();
  const queue: string[] = [];
  const want = (name: string): void => {
    if (byName.has(name) && !needed.has(name)) {
      needed.add(name);
      queue.push(name);
    }
  };
  for (const line of shown) for (const m of (clean[line] ?? '').matchAll(ALIAS_USE)) want(m[0]);
  while (queue.length > 0) for (const used of byName.get(queue.pop()!)!.uses) want(used);
  return aliases.filter((a) => needed.has(a.name)).flatMap((a) => range(a.startLine, a.endLine));
}
