import type { Layout } from './layout';

/** A drawn line: one edge's own part, or the part several edges share up to where they part. */
export type LineRef = { edge: number } | { trunk: number };

/** What a double-clicked line stands for. */
export interface PickedLine {
  /** Its edges, as indices into the layout's `edges`: a shared part stands for all of its own. */
  edges: ReadonlySet<number>;
  /** The nodes at their ends; for a loop's start, step or end, also the variable it joins into. */
  ends: ReadonlySet<string>;
}

/** How a drawn line names itself: `e3` for edge 3, `t1` for trunk 1. */
export function lineName(ref: LineRef): string {
  return 'edge' in ref ? `e${ref.edge}` : `t${ref.trunk}`;
}

/** The line a name stands for; nothing for any other text. */
export function lineOfName(name: string | undefined): LineRef | undefined {
  const match = /^([et])(\d+)$/.exec(name ?? '');
  if (!match) return undefined;
  const index = Number(match[2]);
  return match[1] === 'e' ? { edge: index } : { trunk: index };
}

/**
 * The edges a line is part of, and the nodes at their ends. A branch is one
 * edge, and the shared parts it comes from light up with it; a shared part is
 * all of its edges, so every branch does. Nothing for a line the layout lacks.
 */
export function pickLine(
  layout: Pick<Layout, 'edges' | 'trunks'>,
  ref: LineRef,
): PickedLine | undefined {
  const indices = 'edge' in ref ? [ref.edge] : layout.trunks[ref.trunk]?.edges;
  if (!indices || indices.some((i) => layout.edges[i] === undefined)) return undefined;
  const ends = new Set<string>();
  for (const i of indices) {
    const { source, target, bound } = layout.edges[i]!;
    ends.add(source).add(target);
    // It runs on into the loop's variable, past the loop's box.
    if (bound) ends.add(bound.variable);
  }
  return { edges: new Set(indices), ends };
}

/** A double-clicked line and what it stands for. */
export interface LinePick {
  ref: LineRef;
  line: PickedLine;
}

/**
 * The picked lines after a double-click on `ref`: a picked line lets go,
 * any other joins them. A line the layout lacks changes nothing.
 */
export function togglePick(
  layout: Pick<Layout, 'edges' | 'trunks'>,
  picks: readonly LinePick[],
  ref: LineRef,
): LinePick[] {
  const name = lineName(ref);
  if (picks.some((p) => lineName(p.ref) === name))
    return picks.filter((p) => lineName(p.ref) !== name);
  const line = pickLine(layout, ref);
  return line ? [...picks, { ref, line }] : [...picks];
}

/** The picked lines as one, to colour the drawing by; nothing when none is picked. */
export function unionOf(picks: readonly LinePick[]): PickedLine | undefined {
  if (picks.length === 0) return undefined;
  return {
    edges: new Set(picks.flatMap((p) => [...p.line.edges])),
    ends: new Set(picks.flatMap((p) => [...p.line.ends])),
  };
}

/**
 * The picked line a drawn line is part of: the one it is, else the first
 * picked that has one of its edges. Nothing off them all.
 */
export function pickOn(
  layout: Pick<Layout, 'trunks'>,
  picks: readonly LinePick[],
  ref: LineRef,
): LinePick | undefined {
  const name = lineName(ref);
  const own = 'edge' in ref ? [ref.edge] : (layout.trunks[ref.trunk]?.edges ?? []);
  return (
    picks.find((p) => lineName(p.ref) === name) ??
    picks.find((p) => own.some((i) => p.line.edges.has(i)))
  );
}
