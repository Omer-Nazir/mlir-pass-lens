import type { SsaGraph, Value } from '../ssa/graph';
import { isInside } from '../ssa/buffers';
import type { SourceWay } from '../ssa/memory';
import type { Op } from '../ssa/structure';
import { type Node, nodeKey, regionEnds, sourcesOf, usedValues } from './dataflow';

/** An op that last modified a memref another op uses. */
export interface Modification {
  op: Op;
  /** The name it modified it under. */
  as: Value;
  way: SourceWay;
}

/**
 * The ops that last modified a memref as `user` uses it; none for any other
 * value, or a memref not modified yet. For an op that did so in its regions,
 * the ops in them, when they are shown.
 */
export function lastModified(
  graph: SsaGraph,
  user: Op,
  value: Value,
  isShown: (op: Op) => boolean,
): Modification[] {
  const found: Modification[] = [];
  const add = (change: Modification): void => {
    const { op, way } = change;
    // Where the memref leaves the op's regions, under the name it has outside.
    const inner = regionEnds(graph, op)
      .filter((end) => end.name === change.as)
      .flatMap((end) => end.sources)
      .flatMap((s) => (s.op && isInside(s.op.block.region, op) ? [{ op: s.op, as: s.as }] : []))
      .filter((s) => isShown(s.op));
    if (inner.length > 0) for (const { op, as } of inner) add({ op, as, way });
    else if (!found.some((f) => f.op === op && f.as === change.as)) found.push(change);
  };
  for (const { node, modified, as, way } of sourcesOf(graph, user, value))
    if (modified && node.kind === 'op') add({ op: node.op, as, way });
  return found;
}

/** `← %m as %s at line 3`: on an op using a memref last modified under another name. */
interface ModifiedLabel {
  /** The source line it goes at the end of. */
  line: number;
  text: string;
}

/** At most this many changes are named in a label; the rest are counted. */
const NAMED = 3;

/**
 * The labels of the shown ops. They do in the text what the graph's linking
 * lines do. A memref last modified under the name used needs none: the badges
 * lead to the op that did. `lineNumber` is what the editor numbers a source line.
 */
export function modifiedLabels(
  graph: SsaGraph,
  shown: ReadonlyMap<string, Node>,
  lineNumber: (line: number) => number | undefined,
): ModifiedLabel[] {
  const labels: ModifiedLabel[] = [];
  const isShown = (op: Op): boolean => shown.has(nodeKey({ kind: 'op', op }));
  for (const node of shown.values()) {
    if (node.kind !== 'op') continue;
    const { op } = node;
    const { operands, header } = graph.info[op.id]!;
    for (const value of usedValues(graph, op)) {
      const slot = header.operands[operands.indexOf(value)];
      // A memref used in the regions of an op: labelled there, once that is shown.
      if (
        !slot &&
        value.uses.some((use) => isInside(use.site.block.region, op) && isShown(use.site))
      )
        continue;
      const others = lastModified(graph, op, value, isShown).flatMap(({ op: by, as, way }) => {
        const at = lineNumber(by.startLine);
        // A loop's next iteration is below: its badges say so.
        return as === value || way === 'next' || at === undefined
          ? []
          : [`as ${as.name} at line ${at}`];
      });
      if (others.length === 0) continue;
      const more = others.length - NAMED;
      labels.push({
        line: slot?.line ?? op.startLine,
        text: `← ${value.name} ${others.slice(0, NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`,
      });
    }
  }
  return labels;
}
