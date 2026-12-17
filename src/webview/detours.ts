import type { Box, Point } from './layout';

/**
 * The line showing that an op modifies a memref it doesn't return: from the
 * op's bottom, with an arrowhead pointing out, to where the memref's line
 * goes on below it.
 */
export interface Detour {
  node: string;
  /** The memref, named beside its line out. */
  name: string;
  /** From the op down to where the memref's line goes on. */
  out: Point[];
  /** The middle of the name's left end. */
  label: Point;
  /** The edges that go on from the end of `out`, as indices into the layout's `edges`. */
  edges: number[];
}

/**
 * How far above the op its lines in turn down to it, which keeps the last
 * piece of each long enough for its arrowhead, and how far below it the
 * memref's line goes on.
 */
const ABOVE = 14;
const BELOW = 16;
/** Least room between two lines into an op, and between an outer one and the op's corner. */
const PORT_GAP = 20;
const PORT_EDGE = 12;

/** An op that modifies memrefs: its box, where lines meet it, and the room around it for the lines out. */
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

/** Where an op's lines meet it, from its box's left. */
interface Places {
  width: number;
  /** A modified memref's line, in and out. */
  placeOf: (name: string) => number;
  /** The `i`th of the other values in, and of those out. */
  inAt: (name: string, i: number) => number;
  outAt: (name: string, i: number) => number;
}

/**
 * The frame of an op of size `size` that modifies memrefs. Each memref's line
 * goes in and out at one place, so that its way in and way out line up. An
 * op that places its lines in itself gives `fixed`: where each value's line
 * in ends, from its left.
 */
export function frameOf(
  size: { width: number; height: number },
  values: FrameValues,
  nameSize: (name: string) => { width: number; height: number },
  fixed?: ReadonlyMap<string, number>,
): Frame {
  const { into, out, modifies, isNamed } = values;
  const places = fixed ? fixedPlaces(size, values, fixed) : spreadPlaces(size, values, nameSize);
  const { width, placeOf } = places;
  const ins = into.filter((name) => !modifies.includes(name));
  const outs = out.filter((name) => !modifies.includes(name));
  const names = modifies.map(nameSize);
  // The name of a memref at the op's right end may reach past it.
  const right = Math.max(0, ...modifies.map((name, i) => placeOf(name) + names[i]!.width - width));
  const [top, bottom] = [ABOVE, BELOW];
  const box = { x: 0, y: top, width, height: size.height };
  const under = Math.max(...names.map((name) => name.height));
  const at = (name: string, i: number, other: (name: string, i: number) => number) =>
    modifies.includes(name) ? placeOf(name) : other(name, i);
  const inAt = (name: string, i: number) => at(name, i, places.inAt);
  const outAt = (name: string, i: number) => at(name, i, places.outAt);
  return {
    width: width + right,
    height: top + size.height + bottom + under,
    box,
    into: new Map([
      ...ins.map((name, i) => [name, inAt(name, i)] as const),
      ...modifies.map((name) => [name, inAt(name, 0)] as const),
    ]),
    out: new Map([
      ...outs.map((name, i) => [name, outAt(name, i)] as const),
      ...modifies.map((name) => [name, outAt(name, 0)] as const),
    ]),
    names: new Map(
      outs.flatMap((name, i) =>
        isNamed(name)
          ? [
              [
                name,
                { x: outAt(name, i), y: top + size.height + bottom, ...nameSize(name) },
              ] as const,
            ]
          : [],
      ),
    ),
    detours: (origin) =>
      modifies.map((name) => {
        const x = origin.x + placeOf(name);
        const boxBottom = origin.y + top + size.height;
        return {
          name,
          out: [
            { x, y: boxBottom },
            { x, y: boxBottom + bottom },
          ],
          label: { x, y: boxBottom + bottom + under / 2 },
        };
      }),
  };
}

/** Lines spread over the op, the memrefs it modifies at its ends: half on each side. */
function spreadPlaces(
  size: { width: number },
  { into, out, modifies, isNamed }: FrameValues,
  nameSize: (name: string) => { width: number; height: number },
): Places {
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
  const other = (_: string, i: number) => places[lefts.length + i]!;
  return {
    width,
    placeOf: (name) => places[slots.indexOf(name)]!,
    inAt: other,
    outAt: other,
  };
}

/** Lines in where the op puts them, a memref's line out under its line in, and the other values out spread under the op. */
function fixedPlaces(
  size: { width: number },
  { out, modifies }: FrameValues,
  fixed: ReadonlyMap<string, number>,
): Places {
  const { width } = size;
  const placeOf = (name: string) => fixed.get(name) ?? width / 2;
  const outs = out.filter((name) => !modifies.includes(name));
  return {
    width,
    placeOf,
    inAt: placeOf,
    outAt: (_, i) => (width * (i + 1)) / (outs.length + 1),
  };
}
