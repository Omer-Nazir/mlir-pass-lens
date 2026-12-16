/** The operation a pass ran on. No scope means the top-level operation. */
export interface Scope {
  opName: string;
  /** Symbol name without the leading `@`, if the op has one. */
  symbol: string | undefined;
}

export type When = 'Before' | 'After';

export interface DumpHeader {
  when: When;
  /** Class name, e.g. `CSEPass`; `Unknown pass` when the header doesn't parse. */
  passName: string;
  /** Command-line name, e.g. `cse`; empty when unknown. */
  passArg: string;
  /** `{...}` options as printed, or empty. */
  options: string;
  scope: Scope | undefined;
  failed: boolean;
}

export const UNKNOWN_PASS = 'Unknown pass';

export function unknownHeader(when: When = 'After'): DumpHeader {
  return {
    when,
    passName: UNKNOWN_PASS,
    passArg: '',
    options: '',
    scope: undefined,
    failed: false,
  };
}

/** How every dump header starts. */
export const DUMP_HEADER_PREFIX = '// -----// IR Dump';
const PREFIX = DUMP_HEADER_PREFIX;
const SUFFIX = '//----- //';

export function isHeaderLine(line: string): boolean {
  return line.startsWith(PREFIX) && line.trimEnd().endsWith(SUFFIX);
}

/** The op name a line starts with (after any results); `module` is `builtin.module`. */
export function opNameOfLine(line: string): string | undefined {
  const match = /^(?:%[^=]*=\s*)?(?:"([\w.$]+)"|([A-Za-z_][\w.$]*))/.exec(line);
  const name = match?.[1] ?? match?.[2];
  if (!name) return undefined;
  return name === 'module' ? 'builtin.module' : name;
}

/**
 * The op's own symbol on its header line, without `@`: the first `@name` or
 * `@"name"` (later ones are references in operands or attributes).
 */
export function symbolOfLine(line: string): string | undefined {
  const match = /^[^@]*@(?:"((?:[^"\\]|\\.)*)"|([\w$.-]+))/.exec(line);
  return match?.[1] ?? match?.[2];
}

/** A symbol-less `builtin.module`: the top-level op of a single-file dump. */
export function isTopLevelModuleScope(scope: Scope | undefined): boolean {
  return scope?.opName === 'builtin.module' && scope.symbol === undefined;
}

export function scopeLabel(scope: Scope | undefined): string {
  if (!scope) return '';
  return scope.symbol === undefined ? scope.opName : `${scope.opName} @${scope.symbol}`;
}

/**
 * Parses a dump header line. Accepts both `Name: arg{opts}` and the older
 * `Name (arg)` style, an optional `Failed`, and an optional
 * `('op.name' operation: @sym)` suffix. Never throws: anything that doesn't
 * parse becomes an "Unknown pass" header.
 */
export function parseHeader(line: string): DumpHeader {
  const trimmed = line.trimEnd();
  const inner = trimmed.slice(PREFIX.length, trimmed.length - SUFFIX.length).trim();
  const whenMatch = /^(Before|After)\b\s*/.exec(inner);
  const when: When = whenMatch?.[1] === 'Before' ? 'Before' : 'After';
  const unknown = unknownHeader(when);
  if (!whenMatch) return unknown;

  let rest = inner.slice(whenMatch[0].length);
  const scopeSplit = splitScopeSuffix(rest);
  rest = scopeSplit.rest;

  const nameToken = rest.slice(0, classNameEnd(rest));
  let colonStyle = nameToken.endsWith(':');
  const passName = colonStyle ? nameToken.slice(0, -1) : nameToken;
  if (!passName) return unknown;
  rest = rest.slice(nameToken.length).trimStart();

  let failed = false;
  const failedMatch = /^Failed(:?)(?=\s|\(|$)/.exec(rest);
  if (!colonStyle && failedMatch) {
    failed = true;
    colonStyle = failedMatch[1] === ':';
    rest = rest.slice(failedMatch[0].length).trimStart();
  }

  let argText: string;
  if (colonStyle) {
    argText = rest;
  } else if (rest.startsWith('(') && rest.endsWith(')')) {
    argText = rest.slice(1, -1);
  } else if (rest === '') {
    argText = '';
  } else {
    return { ...unknown, scope: scopeSplit.scope };
  }

  const arg = splitOptions(argText.trim());
  if (arg === undefined) return { ...unknown, scope: scopeSplit.scope };
  return {
    when,
    passName,
    passArg: arg.name,
    options: arg.options,
    scope: scopeSplit.scope,
    failed,
  };
}

/**
 * Where the class name at the start of `text` ends: the first space outside
 * brackets. C++ names have spaces inside them, as in `(anonymous namespace)::Foo`,
 * MSVC's `` `anonymous namespace'::Foo `` and `Foo<A, B>`.
 */
function classNameEnd(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ('(<{`'.includes(ch)) depth++;
    else if (")>}'".includes(ch)) depth--;
    else if (depth === 0 && /\s/.test(ch)) return i;
  }
  return text.length;
}

const SCOPE_SUFFIX = /\s*\('([^']+)' operation(?::\s*@("(?:[^"\\]|\\.)*"|\S+))?\)$/;

function splitScopeSuffix(text: string): { rest: string; scope: Scope | undefined } {
  const match = SCOPE_SUFFIX.exec(text);
  if (!match?.[1]) return { rest: text, scope: undefined };
  return {
    rest: text.slice(0, match.index),
    scope: { opName: match[1], symbol: match[2] },
  };
}

/** Splits `arg{opts}` into its parts; undefined when braces don't balance. */
function splitOptions(text: string): { name: string; options: string } | undefined {
  const brace = text.indexOf('{');
  if (brace < 0) {
    return /\s/.test(text) ? undefined : { name: text, options: '' };
  }
  const name = text.slice(0, brace).trim();
  const options = text.slice(brace);
  let depth = 0;
  for (let i = 0; i < options.length; i++) {
    const ch = options[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0 && i !== options.length - 1) return undefined;
    }
  }
  if (depth !== 0 || /\s/.test(name)) return undefined;
  return { name, options };
}
