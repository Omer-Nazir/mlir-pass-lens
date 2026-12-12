import {
  type ArgumentBinding,
  type Declaration,
  insOutsBindings,
  operandListBindings,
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
      /** The operand it stands for; producer walks continue there. */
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
 * region; when the value is captured into a region, `op` is the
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
  /** Set for uses: the use, and the slot's index in its site's operands. */
  use: { use: Use; operand: number } | undefined;
}

export interface SsaGraph {
  structure: IrStructure;
  /** Indexed by op id. */
  info: OpInfo[];
  values: Value[];
  /** Arguments of each block that has any, in order. */
  blockArguments: Map<Block, Value[]>;
  /** Names by line, sorted by column. */
  namesByLine: Map<number, NameAt[]>;
  /** Walks follow data through memory as well as SSA edges. */
  memory: boolean;
}

export interface GraphOptions {
  /** Follow data through memref buffers (default on). */
  memory?: boolean;
}

export function buildGraph(text: string, options: GraphOptions = {}): SsaGraph {
  const structure = parseStructure(text);
  const { clean } = structure.scanned;
  const values: Value[] = [];
  const defsByRegion = new Map<Region, Map<string, Value>>();
  const namesByLine = new Map<number, NameAt[]>();
  const blockArguments = new Map<Block, Value[]>();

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
  /** `cursor`: the definition is what the cursor finds at this span (once per result group). */
  const newValue = (
    name: string,
    def: ValueDef,
    at: Span,
    region: Region,
    cursor = true,
  ): Value => {
    const span: Span = { line: at.line, start: at.start, end: at.end };
    const value: Value = { id: values.length, name, def, span, region, uses: [] };
    values.push(value);
    // Object literals with a fixed shape: spreads here were a hot spot on large dumps.
    if (cursor) addName({ line: at.line, start: at.start, end: at.end, value, use: undefined });
    return value;
  };

  // Pass 1: every definition, tagged with its region.
  const info: OpInfo[] = structure.ops.map((op) => {
    const header = parseOpHeader(clean, op.startLine, op.headerEndLine);
    const results: Value[] = [];
    for (const r of header.results) {
      for (let k = 0; k < r.count; k++) {
        const name = r.count > 1 ? `${r.name}#${k}` : r.name;
        const def: ValueDef = { kind: 'result', op, index: results.length };
        const value = newValue(name, def, r, op.block.region, k === 0);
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
        const first = region.blocks[0];
        const declarations = [
          ...(block === entry ? header.declarations : []),
          ...(block === first && region.opener
            ? parseLabel(clean, region.opener.start, region.opener.end)
            : []),
          ...(block.labelLine !== undefined
            ? parseLabel(clean, block.labelLine, block.labelEndLine ?? block.labelLine)
            : []),
        ];
        const typedCount = declarations.filter((d) => d.kind === 'typed').length;
        let typedIndex = 0;
        const args: Value[] = [];
        const regionArgs =
          block !== entry
            ? undefined
            : block.labelLine !== undefined
              ? insOutsBindings(header, typedCount)
              : header.declarations.length > 0
                ? operandListBindings(clean, op.startLine, op.headerEndLine, header)
                : undefined;
        declarations.forEach((declaration, index) => {
          let binding: (ArgumentBinding & { op: Op }) | undefined;
          if (declaration.kind === 'binding' && declaration.boundOperand !== undefined) {
            binding = { op, operand: declaration.boundOperand, kind: 'binding' };
          } else if (declaration.kind === 'typed') {
            const mapped = regionArgs?.[typedIndex++];
            if (mapped) binding = { op, ...mapped };
          }
          const def: ValueDef = { kind: 'argument', block, index, declaration, binding };
          const value = newValue(declaration.name, def, declaration, region);
          define(region, declaration.name, value);
          args.push(value);
        });
        if (args.length > 0) blockArguments.set(block, args);
      }
    }
  }

  // Pass 2: resolve each use from its own region outwards.
  const captured = new Map<Op, Set<Value>>();
  for (const opInfo of info) {
    const { op, header } = opInfo;
    header.operands.forEach((slot, operand) => {
      const value = resolve(slot.name, op.block.region, defsByRegion);
      opInfo.operands.push(value);
      if (!value) return; // Unresolved (e.g. truncated text): ignored.
      const user = ancestorIn(op, value.region) ?? op;
      const use: Use = { op: user, site: op, slot, captured: user !== op };
      value.uses.push(use);
      addName({ line: slot.line, start: slot.start, end: slot.end, value, use: { use, operand } });
      if (use.captured) {
        let seen = captured.get(user);
        if (!seen) captured.set(user, (seen = new Set()));
        if (!seen.has(value)) {
          seen.add(value);
          info[user.id]!.captures.push(value);
        }
      }
    });
  }

  for (const list of namesByLine.values()) list.sort((a, b) => a.start - b.start);
  return { structure, info, values, blockArguments, namesByLine, memory: options.memory ?? true };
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

/** An op's producers: its operands' values, then the values it captures. */
export function producersOf(graph: SsaGraph, op: Op): Producer[] {
  const info = graph.info[op.id]!;
  const producers = new Map<Value, Producer>();
  for (const value of info.operands) {
    if (value && !producers.has(value)) producers.set(value, { value, captured: false });
  }
  for (const value of info.captures) {
    if (!producers.has(value)) producers.set(value, { value, captured: true });
  }
  return [...producers.values()];
}

/** Ops using any of this op's results, in text order. */
export function consumersOf(graph: SsaGraph, op: Op): Op[] {
  const users = new Set<Op>();
  for (const result of graph.info[op.id]!.results) for (const use of result.uses) users.add(use.op);
  return [...users].sort((a, b) => a.id - b.id);
}
