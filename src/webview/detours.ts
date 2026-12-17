import type { Box, Point } from './layout';

/**
 * Two lines showing that an op modifies a memref it doesn't return: one out
 * of the op, one round it from the memref's line above. They join below the
 * op, where the memref's line goes on.
 */
export interface Detour {
  node: string;
  /** The memref, named beside the join. */
  name: string;
  /** From the dot on the line above the op, round the op, to the join. */
  round: Point[];
  /** From the op down to the join. */
  out: Point[];
  /** The middle of the name's left end. */
  label: Point;
  /** The edges that go on from the join, as indices into the layout's `edges`. */
  edges: number[];
}

/** How far above the op its memref's line parts, an arrowhead between, and how far below the lines join. */
const ABOVE = 14;
const BELOW = 16;
/** How far beside the op the line goes round it. */
const BESIDE = 13;
/** Lines round one op on the same side are this far apart. */
const APART = 8;
/** Least room between two lines into an op, and between an outer one and the op's corner. */
const PORT_GAP = 20;
const PORT_EDGE = 12;

/** An op that modifies memrefs: its box, where lines meet it, and the room around it for the lines round it. */
export interface Frame {
  /** Its box and the room around it, for the layout. */
  width: number;
  height: number;
  /** Its box, from the frame's top left. */
  box: Box;
  /** Where each value's line meets the op, from the frame's left: in by name, out by name. */
  into: Map<string, number>;
  out: Map<string, number>;
  /** The room for the names of its results beside their lines, from the frame's top left. */
  names: Map<string, Box>;
  /** Places its detours, without their edges, for a frame at `at`. */
  detours: (at: Point) => Omit<Detour, 'node' | 'edges'>[];
}

/** The values with lines into and out of an op. */
export interface FrameValues {
  into: readonly string[];
  out: readonly string[];
  /** The memrefs it modifies. */
  modifies: readonly string[];
  /** Whether a value out of it has its name beside its line, as a memref always has. */
  isNamed: (value: string) => boolean;
}

/**
 * The frame of an op of size `size` that modifies memrefs. The memrefs are at
 * its ends, so their lines go round without crossing it: one to the right, two
 * one each way.
 */
export function frameOf(
  size: { width: number; height: number },
  { into, out, modifies, isNamed }: FrameValues,
  nameSize: (name: string) => { width: number; height: number },
): Frame {
  const lefts = modifies.slice(0, Math.floor(modifies.length / 2));
  const rights = modifies.slice(lefts.length);
  const only = (names: readonly string[]) => names.filter((name) => !modifies.includes(name));
  const ins = only(into);
  const outs = only(out);
  // A value going in and one coming out may be one above the other.
  const middle = Array.from({ length: Math.max(ins.length, outs.length) }, (_, i) => i);
  const slots = [...lefts, ...middle, ...rights];
  // A name goes right of its line, before the next one.
  const starts: number[] = [];
  let span = 0;
  slots.forEach((slot, i) => {
    starts.push(span);
    const name =
      typeof slot === 'string' ? slot : outs.filter(isNamed).find((n) => n === outs[slot]);
    if (i < slots.length - 1)
      span += name === undefined ? PORT_GAP : Math.max(PORT_GAP, nameSize(name).width);
  });
  const width = Math.max(size.width, span + 2 * PORT_EDGE);
  const margin = Math.min(width / (2 * slots.length), (width - span) / 2);
  const stretch = span === 0 ? 1 : (width - 2 * margin) / span;
  const places = starts.map((start) => margin + start * stretch);
  const placeOf = (name: string) => places[slots.indexOf(name)]!;

  // The outermost line on a side goes round nearest.
  const level = new Map([
    ...lefts.map((name, i) => [name, i] as const),
    ...rights.map((name, i) => [name, rights.length - 1 - i] as const),
  ]);
  const deepest = Math.max(...level.values()) * APART;
  const aside = (names: readonly string[]) =>
    names.length === 0 ? 0 : BESIDE + (names.length - 1) * APART + 2;
  const left = aside(lefts);
  const names = modifies.map(nameSize);
  const past = modifies.map((name, i) => placeOf(name) + names[i]!.width - width);
  const right = Math.max(aside(rights), ...past);
  const top = ABOVE + deepest;
  const bottom = BELOW + deepest;
  const box = { x: left, y: top, width, height: size.height };
  const under = Math.max(...names.map((name) => name.height));
  const at = (name: string, i: number) =>
    left + (modifies.includes(name) ? placeOf(name) : places[lefts.length + i]!);
  return {
    width: left + width + right,
    height: top + size.height + bottom + under,
    box,
    into: new Map([
      ...ins.map((name, i) => [name, at(name, i)] as const),
      ...modifies.map((name) => [name, at(name, 0)] as const),
    ]),
    out: new Map([
      ...outs.map((name, i) => [name, at(name, i)] as const),
      ...modifies.map((name) => [name, at(name, 0)] as const),
    ]),
    names: new Map(
      outs.flatMap((name, i) =>
        isNamed(name)
          ? [[name, { x: at(name, i), y: top + size.height + bottom, ...nameSize(name) }] as const]
          : [],
      ),
    ),
    detours: (origin) =>
      modifies.map((name) => {
        const x = origin.x + left + placeOf(name);
        const [boxLeft, boxTop] = [origin.x + left, origin.y + top];
        const boxBottom = boxTop + size.height;
        const extra = level.get(name)! * APART;
        const above = boxTop - ABOVE - extra;
        const below = boxBottom + BELOW + extra;
        const side = rights.includes(name)
          ? boxLeft + width + BESIDE + extra
          : boxLeft - BESIDE - extra;
        return {
          name,
          round: [
            { x, y: above },
            { x: side, y: above },
            { x: side, y: below },
            { x, y: below },
          ],
          out: [
            { x, y: boxBottom },
            { x, y: below },
          ],
          label: { x, y: boxBottom + bottom + under / 2 },
        };
      }),
  };
}
