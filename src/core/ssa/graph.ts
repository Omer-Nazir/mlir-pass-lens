import {
  type ArgumentBinding,
  type Declaration,
  insOutsBindings,
  type OperandSlot,
  parseLabel,
  parseOpHeader,
  type ParsedHeader,
  type Span,
} from './opHeader';
import { type Block, type IrStructure, type Op, parseStructure, type Region } from './structure';

export type ValueDef =
  | { kind: 'result'; op: Op; index: number }
  | {
      kind: 'argument';
      block: Block;
      index: number;
      declaration: Declaration;
      /** For `iter_args`/`shared_outs` bindings and `ins`/`outs` region arguments: the operand it stands for. */
      binding: (ArgumentBinding & { op: Op }) | undefined;
    };

export interface Value {
  id: number;
  /** As written at the definition: `%0`, `%a#1`, `%arg0`. */
  name: string;
  def: ValueDef;
  /** Where the name is defined. */
  span: Span;
  /** The region the definition is in. */
  region: Region;
  uses: Use[];
}

/**
 * A use of a value. `op` is the user in the graph, always in the value's
 * region; when the value is captured into a region (SPEC §6.6), `op` is the
 * region's owner and `site` is the inner op that names it.
 */
export interface Use {
  op: Op;
  site: Op;
  slot: OperandSlot;
  captured: boolean;
}

export interface OpInfo {
  op: Op;
  header: ParsedHeader;
  /** Resolved value of each operand slot (undefined when it resolves to nothing). */
  operands: (Value | undefined)[];
  results: Value[];
  /** Values defined outside and used inside this op's regions, in first-use order. */
  captures: Value[];
}

/** A name on a line: a definition or a use, for mapping the cursor to a value. */
export interface NameAt extends Span {
  value: Value;
  /** Set for uses: the op whose header holds it, and its slot index there. */
  use: { op: Op; operand: number } | undefined;
}

export interface SsaGraph {
  structure: IrStructure;
  /** Indexed by op id. */
  info: OpInfo[];
  values: Value[];
  /** Names by line, sorted by column. */
  namesByLine: Map<number, NameAt[]>;
}

export function buildGraph(text: string): SsaGraph {
  const structure = parseStructure(text);
  const { clean } = structure.scanned;
  const values: Value[] = [];
  const defsByRegion = new Map<Region, Map<string, Value>>();
  const namesByLine = new Map<number, NameAt[]>();

  const addName = (name: NameAt): void => {
    const list = namesByLine.get(name.line);
    if (list) list.push(name);
    else namesByLine.set(name.line, [name]);
  };
  const define = (region: Region, key: string, value: Value): void => {
    let defs = defsByRegion.get(region);
    if (!defs) defsByRegion.set(region, (defs = new Map()));
    // The first definition of a name in a region wins; a reprinted name is broken IR anyway.
    if (!defs.has(key)) defs.set(key, value);
  };
  const newValue = (name: string, def: ValueDef, at: Span, region: Region): Value => {
    const span: Span = { line: at.line, start: at.start, end: at.end };
    const value: Value = { id: values.length, name, def, span, region, uses: [] };
    values.push(value);
    addName({ ...span, value, use: undefined });
    return value;
  };

  // Pass 1: every definition, tagged with its region.
  const info: OpInfo[] = structure.ops.map((op) => {
    const header = parseOpHeader(clean, op.startLine, op.headerEndLine);
    const results: Value[] = [];
    for (const r of header.results) {
      for (let k = 0; k < r.count; k++) {
        const name = r.count > 1 ? `${r.name}#${k}` : r.name;
        const value = newValue(
          name,
          { kind: 'result', op, index: results.length },
          r,
          op.block.region,
        );
        define(op.block.region, `${r.name}#${k}`, value);
        if (k === 0) define(op.block.region, r.name, value);
        results.push(value);
      }
    }
    return { op, header, operands: [], results, captures: [] };
  });

  for (const { op, header } of info) {
    const entry = op.regions[0]?.blocks[0];
    for (const region of op.regions) {
      for (const block of region.blocks) {
        const declarations = [
          ...(block === entry ? header.declarations : []),
          ...(block.labelLine !== undefined
            ? parseLabel(clean, block.labelLine, block.labelEndLine ?? block.labelLine)
            : []),
        ];
        const labelArgs = declarations.filter((d) => d.kind === 'typed');
        const regionArgs =
          block === entry && block.labelLine !== undefined
            ? insOutsBindings(header, labelArgs.length)
            : undefined;
        declarations.forEach((declaration, index) => {
          let binding: (ArgumentBinding & { op: Op }) | undefined;
          if (declaration.kind === 'binding' && declaration.boundOperand !== undefined) {
            binding = { op, operand: declaration.boundOperand, out: false };
          } else if (regionArgs && declaration.kind === 'typed') {
            const mapped = regionArgs[labelArgs.indexOf(declaration)];
            if (mapped) binding = { op, ...mapped };
          }
          const def: ValueDef = { kind: 'argument', block, index, declaration, binding };
          define(region, declaration.name, newValue(declaration.name, def, declaration, region));
        });
      }
    }
  }

  // Pass 2: resolve each use from its own region outwards.
  for (const opInfo of info) {
    const { op, header } = opInfo;
    header.operands.forEach((slot, operand) => {
      const value = resolve(slot.name, op.block.region, defsByRegion);
      opInfo.operands.push(value);
      if (!value) return; // Unresolved (e.g. truncated text): ignored.
      addName({ line: slot.line, start: slot.start, end: slot.end, value, use: { op, operand } });
      const user = ancestorIn(op, value.region) ?? op;
      const captured = user !== op;
      value.uses.push({ op: user, site: op, slot, captured });
      if (captured) {
        const owner = info[user.id]!;
        if (!owner.captures.includes(value)) owner.captures.push(value);
      }
    });
  }

  for (const list of namesByLine.values()) list.sort((a, b) => a.start - b.start);
  return { structure, info, values, namesByLine };
}

function resolve(
  name: string,
  from: Region,
  defsByRegion: Map<Region, Map<string, Value>>,
): Value | undefined {
  for (let region: Region | undefined = from; region; region = region.parent?.region) {
    const value = defsByRegion.get(region)?.get(name);
    if (value) return value;
  }
  return undefined;
}

/** The op enclosing (or equal to) `op` that sits directly in `region`. */
function ancestorIn(op: Op, region: Region): Op | undefined {
  for (let current: Op | undefined = op; current; current = current.block.region.owner) {
    if (current.block.region === region) return current;
  }
  return undefined;
}

export interface Producer {
  value: Value;
  /** The value is captured into the op's regions rather than an operand. */
  captured: boolean;
}

/** An op's producers: its operands' values, then the values it captures (SPEC §6.1). */
export function producersOf(graph: SsaGraph, op: Op): Producer[] {
  const info = graph.info[op.id]!;
  const seen = new Set<Value>();
  const producers: Producer[] = [];
  for (const value of info.operands) {
    if (value && !seen.has(value)) {
      seen.add(value);
      producers.push({ value, captured: false });
    }
  }
  for (const value of info.captures) {
    if (!seen.has(value)) {
      seen.add(value);
      producers.push({ value, captured: true });
    }
  }
  return producers;
}

/** The op that defines a value: the result's op, or none for a block argument. */
export function definingOp(value: Value): Op | undefined {
  return value.def.kind === 'result' ? value.def.op : undefined;
}

/** Ops using any of this op's results, in text order. */
export function consumersOf(graph: SsaGraph, op: Op): Op[] {
  const users = new Set<Op>();
  for (const result of graph.info[op.id]!.results) for (const use of result.uses) users.add(use.op);
  return [...users].sort((a, b) => a.id - b.id);
}
