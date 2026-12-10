/**
 * Reads the SSA names of an op header or block label (SPEC §6.1, §6.4) from
 * clean lines (strings and comments blanked), keeping positions.
 */

export interface Span {
  line: number;
  start: number;
  end: number;
}

export type OperandGroup = 'ins' | 'outs' | 'plain';

/** A use of a value in the header: `%x`, or `%x#1` for one result of a group. */
export interface OperandSlot extends Span {
  name: string;
  group: OperandGroup;
}

export type DeclarationKind =
  /** `%x: type`, in a signature, region signature or block label. */
  | 'typed'
  /** An induction variable: `scf.for %iv = ...`, `scf.forall (%i, %j) in ...`. */
  | 'induction'
  /** `iter_args(%acc = %init)`, `shared_outs(%o = %x)`: stands for an operand. */
  | 'binding';

export interface Declaration extends Span {
  name: string;
  kind: DeclarationKind;
  /** For bindings: the index of the bound operand in `operands`. */
  boundOperand: number | undefined;
}

export interface Result extends Span {
  /** The printed name, e.g. `%a` for `%a:2`. */
  name: string;
  /** Number of results it defines (`%a:2` defines `%a#0` and `%a#1`). */
  count: number;
}

export interface ParsedHeader {
  results: Result[];
  operands: OperandSlot[];
  declarations: Declaration[];
}

const SSA = /%[\w$.-]+(?:#\d+)?/g;
const RESULT_LIST = /^(\s*)((?:%[\w$.-]+(?::\d+)?\s*,\s*)*%[\w$.-]+(?::\d+)?)\s*=/;

/** Parses the header lines `[start, end]` of an op. */
export function parseOpHeader(clean: readonly string[], start: number, end: number): ParsedHeader {
  const text = joinLines(clean, start, end);
  const results: Result[] = [];
  let from = 0;
  const resultList = RESULT_LIST.exec(text.value);
  if (resultList) {
    from = resultList[0].length;
    const listStart = resultList[1]!.length;
    for (const m of resultList[2]!.matchAll(/%([\w$.-]+)(?::(\d+))?/g)) {
      const at = listStart + m.index;
      results.push({
        name: `%${m[1]}`,
        count: m[2] ? Number(m[2]) : 1,
        ...text.span(at, at + 1 + m[1]!.length),
      });
    }
  }
  return { results, ...readNames(text, from) };
}

/** Parses a block label `^bb0(%a: f32, ...)`: its arguments are typed declarations. */
export function parseLabel(clean: readonly string[], start: number, end: number): Declaration[] {
  const text = joinLines(clean, start, end);
  return readNames(text, 0).declarations;
}

interface JoinedText {
  value: string;
  span(from: number, to: number): Span;
}

function joinLines(clean: readonly string[], start: number, end: number): JoinedText {
  const offsets: number[] = [];
  let value = '';
  for (let line = start; line <= end; line++) {
    offsets.push(value.length);
    value += (clean[line] ?? '') + '\n';
  }
  return {
    value,
    span(from: number, to: number): Span {
      let i = offsets.length - 1;
      while (i > 0 && offsets[i]! > from) i--;
      return { line: start + i, start: from - offsets[i]!, end: to - offsets[i]! };
    },
  };
}

interface Group {
  /** The identifier right before the `(`, e.g. `ins`, `iter_args`; empty if none. */
  keyword: string;
  /** Names seen directly inside, for `(%i, %j) in` induction variables. */
  names: { name: string; at: number }[];
  /** Something other than a bare `%name` list appeared inside. */
  mixed: boolean;
}

/**
 * Classifies every SSA name after `from`: a declaration (typed, induction
 * variable or binding) or a use, tracking which `ins(`/`outs(` group a use
 * sits in.
 */
function readNames(
  text: JoinedText,
  from: number,
): { operands: OperandSlot[]; declarations: Declaration[] } {
  const value = text.value;
  const operands: OperandSlot[] = [];
  const declarations: Declaration[] = [];
  const groups: Group[] = [];
  /** Names in a `(...)` group, classified when the group closes. */
  const pending = new Map<Group, OperandSlot[]>();
  let bindingFor: Declaration | undefined;
  /** Bound operands by declaration; turned into indices once operands are sorted. */
  const bound = new Map<Declaration, OperandSlot>();

  const groupOf = (): OperandGroup => {
    for (let i = groups.length - 1; i >= 0; i--) {
      const k = groups[i]!.keyword;
      if (k === 'ins' || k === 'outs') return k;
    }
    return 'plain';
  };

  let i = from;
  while (i < value.length) {
    const ch = value[i]!;
    if (ch === '(') {
      const keyword =
        /([A-Za-z_][\w$]*)\s*$/.exec(value.slice(Math.max(from, i - 40), i))?.[1] ?? '';
      const group: Group = { keyword, names: [], mixed: false };
      if (groups.length > 0) groups[groups.length - 1]!.mixed = true;
      groups.push(group);
      pending.set(group, []);
      i++;
      continue;
    }
    if (ch === ')') {
      const group = groups.pop();
      if (group)
        closeGroup(group, value.slice(i + 1), pending.get(group) ?? [], operands, declarations);
      i++;
      continue;
    }
    if (ch !== '%') {
      if (!/[\s,]/.test(ch) && groups.length > 0) groups[groups.length - 1]!.mixed = true;
      i++;
      continue;
    }
    SSA.lastIndex = i;
    const m = SSA.exec(value);
    if (!m || m.index !== i) {
      i++;
      continue;
    }
    const name = m[0];
    const end = i + name.length;
    const after = value.slice(end);
    const span = text.span(i, end);
    const inGroup = groups[groups.length - 1];
    if (/^:(?!\d)/.test(after)) {
      declarations.push({ name, kind: 'typed', boundOperand: undefined, ...span });
      if (inGroup) inGroup.mixed = true;
    } else if (/^\s*=\s*%/.test(after)) {
      // `%acc = %init` binds inside a group; `scf.for %iv = %lb` declares an induction variable.
      const kind: DeclarationKind = inGroup ? 'binding' : 'induction';
      const decl: Declaration = { name, kind, boundOperand: undefined, ...span };
      declarations.push(decl);
      if (kind === 'binding') bindingFor = decl;
      if (inGroup) inGroup.mixed = true;
    } else {
      const slot: OperandSlot = { name, group: groupOf(), ...span };
      if (bindingFor) {
        bound.set(bindingFor, slot);
        bindingFor = undefined;
        operands.push(slot);
        if (inGroup) inGroup.mixed = true;
      } else if (inGroup) {
        inGroup.names.push({ name, at: i });
        pending.get(inGroup)!.push(slot);
      } else {
        operands.push(slot);
      }
    }
    i = end;
  }
  // Unclosed groups (truncated text): their names are uses.
  for (const group of groups) for (const slot of pending.get(group) ?? []) operands.push(slot);
  operands.sort((a, b) => a.line - b.line || a.start - b.start);
  for (const [decl, slot] of bound) decl.boundOperand = operands.indexOf(slot);
  return { operands, declarations };
}

/**
 * A group of bare names followed by `in` (`scf.forall (%i, %j) in`) or `=`
 * (`scf.parallel (%i) = (...)`) declares induction variables; otherwise its
 * names are uses.
 */
function closeGroup(
  group: Group,
  rest: string,
  names: OperandSlot[],
  operands: OperandSlot[],
  declarations: Declaration[],
): void {
  const declares = !group.mixed && names.length > 0 && /^\s*(?:in\b|=)/.test(rest);
  for (const slot of names) {
    if (declares) {
      const { name, line, start, end } = slot;
      declarations.push({ name, kind: 'induction', boundOperand: undefined, line, start, end });
    } else {
      operands.push(slot);
    }
  }
}

export interface ArgumentBinding {
  /** Index into the op's `operands`. */
  operand: number;
  /** The operand comes from `outs(...)`. */
  out: boolean;
}

/**
 * Maps the arguments of a region's entry block to the op's `ins(...)` then
 * `outs(...)` operands, in order (SPEC §6.4). Undefined when the op has no
 * such operands or the counts don't match: the arguments stay plain
 * boundaries.
 */
export function insOutsBindings(
  header: ParsedHeader,
  argumentCount: number,
): ArgumentBinding[] | undefined {
  const bindings: ArgumentBinding[] = [];
  for (const group of ['ins', 'outs'] as const) {
    header.operands.forEach((slot, operand) => {
      if (slot.group === group) bindings.push({ operand, out: group === 'outs' });
    });
  }
  return bindings.length > 0 && bindings.length === argumentCount ? bindings : undefined;
}
