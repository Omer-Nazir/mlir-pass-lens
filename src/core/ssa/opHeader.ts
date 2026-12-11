/**
 * Reads the SSA names of an op header or block label from
 * clean lines (strings and comments blanked), keeping positions.
 */

export interface Span {
  line: number;
  start: number;
  end: number;
}

type OperandGroup = 'ins' | 'outs' | 'plain';

/** A use of a value in the header: `%x`, or `%x#1` for one result of a group. */
export interface OperandSlot extends Span {
  name: string;
  group: OperandGroup;
}

type DeclarationKind =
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
  /** For bindings: the keyword of their group, `iter_args` or `shared_outs`. */
  group: string | undefined;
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
  /** Maps offsets to line and column; offsets must not decrease between calls. */
  span(from: number, to: number): Span;
}

function joinLines(clean: readonly string[], start: number, end: number): JoinedText {
  const offsets: number[] = [];
  let value = '';
  for (let line = start; line <= end; line++) {
    offsets.push(value.length);
    value += (clean[line] ?? '') + '\n';
  }
  let cursor = 0;
  return {
    value,
    span(from: number, to: number): Span {
      if (offsets[cursor]! > from) cursor = 0;
      while (cursor + 1 < offsets.length && offsets[cursor + 1]! <= from) cursor++;
      const base = offsets[cursor]!;
      return { line: start + cursor, start: from - base, end: to - base };
    },
  };
}

interface Group {
  /** The identifier right before the `(`, e.g. `ins`, `iter_args`; empty if none. */
  keyword: string;
  /** Offset of the `(`. */
  open: number;
  /** Names directly inside, classified when the group closes. */
  slots: OperandSlot[];
}

/** Only these characters matter; the loop jumps between them. */
const INTERESTING = /[()%]/g;
/** A group holding nothing but `%name`s, as in `scf.forall (%i, %j) in`. */
const BARE_NAMES = /^[\s,]*(?:%[\w$.-]+(?:#\d+)?[\s,]*)*$/;
// Sticky, so each test reads only at the given position.
const SSA_AT = /%[\w$.-]+(?:#\d+)?/y;
const TYPED_AFTER = /:(?!\d)/y;
const BINDS_AFTER = /\s*=\s*%/y;
const ASSIGNED_AFTER = /\s*=(?![=>])/y;
const DECLARES_AFTER = /\s*(?:in\b|=(?![=>]))/y;

function stickyTest(re: RegExp, text: string, at: number): boolean {
  re.lastIndex = at;
  return re.test(text);
}

/** The identifier ending right before `at` (spaces allowed), e.g. `outs` in `outs (`. */
function keywordBefore(text: string, at: number, from: number): string {
  let end = at;
  while (end > from && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
  let start = end;
  while (start > from && /[\w$]/.test(text[start - 1]!)) start--;
  return /^[A-Za-z_]/.test(text.slice(start, end)) ? text.slice(start, end) : '';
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

  INTERESTING.lastIndex = from;
  for (let m = INTERESTING.exec(value); m; m = INTERESTING.exec(value)) {
    const i = m.index;
    const inGroup = groups[groups.length - 1];
    if (m[0] === '(') {
      groups.push({ keyword: keywordBefore(value, i, from), open: i, slots: [] });
      continue;
    }
    if (m[0] === ')') {
      const group = groups.pop();
      if (!group) continue;
      const declares =
        group.slots.length > 0 &&
        stickyTest(DECLARES_AFTER, value, i + 1) &&
        BARE_NAMES.test(value.slice(group.open + 1, i));
      closeGroup(group, declares, operands, declarations);
      continue;
    }
    SSA_AT.lastIndex = i;
    const name = SSA_AT.exec(value)?.[0];
    if (!name) continue;
    const end = i + name.length;
    INTERESTING.lastIndex = end;
    const span = text.span(i, end);
    if (stickyTest(TYPED_AFTER, value, end)) {
      declarations.push({
        name,
        kind: 'typed',
        boundOperand: undefined,
        group: undefined,
        ...span,
      });
    } else if (stickyTest(ASSIGNED_AFTER, value, end)) {
      // `%acc = %init` inside a group binds; `scf.for %iv = %lb` and
      // `affine.for %i = 0` declare an induction variable.
      const kind: DeclarationKind =
        inGroup && stickyTest(BINDS_AFTER, value, end) ? 'binding' : 'induction';
      const group = kind === 'binding' ? inGroup?.keyword : undefined;
      const decl: Declaration = { name, kind, boundOperand: undefined, group, ...span };
      declarations.push(decl);
      if (kind === 'binding') bindingFor = decl;
    } else {
      const slot: OperandSlot = { name, group: groupOf(), ...span };
      if (bindingFor) {
        bound.set(bindingFor, slot);
        bindingFor = undefined;
        operands.push(slot);
      } else if (inGroup) {
        inGroup.slots.push(slot);
      } else {
        operands.push(slot);
      }
    }
  }
  // Unclosed groups (truncated text): their names are uses.
  for (const group of groups) operands.push(...group.slots);
  operands.sort((a, b) => a.line - b.line || a.start - b.start);
  const index = new Map(operands.map((slot, k) => [slot, k]));
  for (const [decl, slot] of bound) decl.boundOperand = index.get(slot);
  return { operands, declarations };
}

/**
 * A group of bare names followed by `in` (`scf.forall (%i, %j) in`) or `=`
 * (`scf.parallel (%i) = (...)`) declares induction variables; otherwise its
 * names are uses.
 */
function closeGroup(
  group: Group,
  declares: boolean,
  operands: OperandSlot[],
  declarations: Declaration[],
): void {
  for (const slot of group.slots) {
    if (declares) {
      const { name, line, start, end } = slot;
      declarations.push({
        name,
        kind: 'induction',
        boundOperand: undefined,
        group: undefined,
        line,
        start,
        end,
      });
    } else {
      operands.push(slot);
    }
  }
}

export interface ArgumentBinding {
  /** Index into the op's `operands`. */
  operand: number;
  /**
   * `binding`: `iter_args(%acc = %init)`-style, already visible in the text;
   * `ins`/`outs`: a region argument standing for that group's operand.
   */
  kind: 'binding' | 'ins' | 'outs';
}

/**
 * Maps the arguments of a region's entry block to the op's `ins(...)` then
 * `outs(...)` operands, in order. Undefined when the op has no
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
      if (slot.group === group) bindings.push({ operand, kind: group });
    });
  }
  return bindings.length > 0 && bindings.length === argumentCount ? bindings : undefined;
}

/**
 * Maps region arguments declared in an op's header after its operands, as
 * in `flow.dispatch.workgroups(%0, %1) : ... = (%arg2: ..., %arg3: ...)`,
 * to the operands of the op's first parenthesized list, in order. Arguments
 * past that list (the op's results) stay plain boundaries. Undefined when
 * the list holds no operands (a `func.func` signature declares, it doesn't use).
 */
export function operandListBindings(
  clean: readonly string[],
  start: number,
  end: number,
  header: ParsedHeader,
): ArgumentBinding[] | undefined {
  const text = joinLines(clean, start, end).value;
  const from = RESULT_LIST.exec(text)?.[0].length ?? 0;
  const names: string[] = [];
  const stack: string[] = [];
  let listDone = false;
  for (let i = from; i < text.length && !listDone; i++) {
    const c = text[i]!;
    if (c === '"') {
      i = text.indexOf('"', i + 1);
      if (i < 0) break;
    } else if ('([{<'.includes(c)) {
      stack.push(c);
    } else if (')]}>'.includes(c)) {
      // `->` is not a closer.
      if (c === '>' && text[i - 1] === '-') continue;
      stack.pop();
      if (c === ')' && stack.length === 0) listDone = true;
    } else if (c === ':' && stack.length === 0) {
      break;
    } else if (c === '%' && stack.length === 1 && stack[0] === '(') {
      const name = /^%[\w$.-]+(?:#\d+)?/.exec(text.slice(i))?.[0];
      if (name) {
        names.push(name);
        i += name.length - 1;
      }
    }
  }
  const used = new Set<number>();
  const bindings: ArgumentBinding[] = [];
  for (const name of names) {
    const operand = header.operands.findIndex((s, k) => s.name === name && !used.has(k));
    if (operand < 0) return undefined;
    used.add(operand);
    bindings.push({ operand, kind: 'ins' });
  }
  return bindings.length > 0 ? bindings : undefined;
}
