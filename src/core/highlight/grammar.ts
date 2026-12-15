import { isRecord } from '../typeGuards';
import { toJsRegExp } from './grammarRegex';

/**
 * A TextMate grammar, as a language extension contributes it, run without the
 * editor: enough of the format (match, begin/end, captures, includes and a
 * repository) to colour a few hundred lines the way the editor does.
 */
export interface Grammar {
  scopeName: string;
  patterns: readonly RawRule[];
  repository: ReadonlyMap<string, RawRule>;
}

/** One entry of a grammar's `patterns` or `repository`, as written. */
type RawRule = Record<string, unknown>;

/** A grammar from its parsed JSON, or undefined when it has no scope name or patterns. */
export function parseGrammar(json: unknown): Grammar | undefined {
  if (!isRecord(json) || typeof json['scopeName'] !== 'string') return undefined;
  const patterns = rules(json['patterns']);
  const repository = new Map<string, RawRule>();
  const repo = json['repository'];
  if (isRecord(repo))
    for (const [key, value] of Object.entries(repo))
      if (isRecord(value)) repository.set(key, value);
  return { scopeName: json['scopeName'], patterns, repository };
}

/** A run of a line and the scopes it is in, outermost first. */
export interface Token {
  start: number;
  end: number;
  scopes: readonly string[];
}

/**
 * The editor leaves longer lines uncoloured (`editor.maxTokenizationLineLength`);
 * so does this, and searching them would take long.
 */
export const MAX_LINE_LENGTH = 20_000;

/** Tokens per line of `lines`, which are read as one document from its start. */
export function tokenize(grammar: Grammar, lines: readonly string[]): Token[][] {
  const compiler = new Compiler(grammar);
  let stack: readonly Frame[] = [{ patterns: grammar.patterns, scopes: [grammar.scopeName] }];
  return lines.map((line) => {
    if (line.length > MAX_LINE_LENGTH) {
      const top = stack[stack.length - 1]!;
      const scopes = top.content ?? top.scopes;
      return [{ start: 0, end: line.length, scopes }];
    }
    const result = tokenizeLine(compiler, line, stack);
    stack = result.stack;
    return result.tokens;
  });
}

interface Frame {
  patterns: readonly RawRule[];
  /** The scopes of the begin and end text. */
  scopes: readonly string[];
  /** The scopes of the text between them: `scopes` plus any content name. */
  content?: readonly string[];
  end?: RegExp;
  endCaptures?: unknown;
}

type Rule =
  | { kind: 'match'; regex: RegExp; name?: string; captures: unknown }
  | {
      kind: 'begin';
      regex: RegExp;
      /** The end pattern's source: it may refer to what begin captured. */
      end: string;
      name?: string;
      contentName?: string;
      beginCaptures: unknown;
      endCaptures: unknown;
      patterns: readonly RawRule[];
    };

/** Turns raw rules into compiled ones once per grammar; rules it cannot run are dropped. */
class Compiler {
  private readonly compiled = new WeakMap<RawRule, Rule | null>();
  private readonly flattened = new WeakMap<readonly RawRule[], readonly Rule[]>();

  constructor(private readonly grammar: Grammar) {}

  /** The match and begin rules of `patterns`, includes followed, in order. */
  candidates(patterns: readonly RawRule[]): readonly Rule[] {
    let found = this.flattened.get(patterns);
    if (!found) {
      const out: Rule[] = [];
      this.collect(patterns, out, new Set());
      found = out;
      this.flattened.set(patterns, found);
    }
    return found;
  }

  private collect(patterns: readonly RawRule[], out: Rule[], seen: Set<RawRule>): void {
    for (const raw of patterns) {
      if (seen.has(raw)) continue;
      const include = raw['include'];
      if (typeof include === 'string') {
        // Includes can be recursive: each rule joins the list once.
        seen.add(raw);
        this.collect(this.resolve(include), out, seen);
        continue;
      }
      const rule = this.compile(raw);
      if (rule) out.push(rule);
      // A rule with only patterns groups others.
      else if (raw['match'] === undefined && raw['begin'] === undefined) {
        seen.add(raw);
        this.collect(rules(raw['patterns']), out, seen);
      }
    }
  }

  /** `#name` from the repository, the grammar itself, or nothing for other grammars. */
  private resolve(include: string): readonly RawRule[] {
    if (include === '$self' || include === '$base') return this.grammar.patterns;
    if (!include.startsWith('#')) return [];
    const rule = this.grammar.repository.get(include.slice(1));
    return rule ? [rule] : [];
  }

  private compile(raw: RawRule): Rule | undefined {
    const cached = this.compiled.get(raw);
    if (cached !== undefined) return cached ?? undefined;
    const rule = compileRule(raw);
    this.compiled.set(raw, rule ?? null);
    return rule;
  }
}

function compileRule(raw: RawRule): Rule | undefined {
  const name = typeof raw['name'] === 'string' ? raw['name'] : undefined;
  if (typeof raw['match'] === 'string') {
    const regex = toJsRegExp(raw['match']);
    return regex && { kind: 'match', regex, ...(name && { name }), captures: raw['captures'] };
  }
  if (typeof raw['begin'] === 'string' && typeof raw['end'] === 'string') {
    const regex = toJsRegExp(raw['begin']);
    if (!regex || !toJsRegExp(raw['end'])) return undefined;
    const contentName = typeof raw['contentName'] === 'string' ? raw['contentName'] : undefined;
    return {
      kind: 'begin',
      regex,
      end: raw['end'],
      ...(name && { name }),
      ...(contentName && { contentName }),
      beginCaptures: raw['beginCaptures'] ?? raw['captures'],
      endCaptures: raw['endCaptures'] ?? raw['captures'],
      patterns: rules(raw['patterns']),
    };
  }
  return undefined;
}

function rules(value: unknown): RawRule[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/**
 * A search that found nothing from one point finds nothing from a later one,
 * and one that found a match still at or past the position finds the same:
 * remembering both keeps a long line from being searched over and over.
 */
class LineSearch {
  private readonly last = new Map<RegExp, { from: number; match: RegExpExecArray | null }>();

  constructor(private readonly line: string) {}

  exec(regex: RegExp, from: number): RegExpExecArray | null {
    const last = this.last.get(regex);
    if (last && last.from <= from && (last.match === null || last.match.index >= from))
      return last.match;
    regex.lastIndex = from;
    const match = regex.exec(this.line);
    this.last.set(regex, { from, match });
    return match;
  }
}

/** How deep begin rules may nest before more are read as plain matches. */
const MAX_DEPTH = 100;

function tokenizeLine(
  compiler: Compiler,
  line: string,
  start: readonly Frame[],
): { tokens: Token[]; stack: Frame[] } {
  const stack = [...start];
  const tokens: Token[] = [];
  const search = new LineSearch(line);
  let pos = 0;
  // An empty begin or end changes the stack without moving on: a grammar can
  // loop there, so a few in a row end the line.
  let still = 0;
  while (pos < line.length && still < MAX_DEPTH) {
    const frame = stack[stack.length - 1]!;
    const content = frame.content ?? frame.scopes;
    const best = earliest(compiler, search, frame, pos);
    if (!best) break;
    const { match, rule } = best;
    if (match.index > pos) tokens.push({ start: pos, end: match.index, scopes: content });
    if (rule === 'end') {
      tokens.push(...paint(compiler, match, frame.scopes, frame.endCaptures));
      if (stack.length > 1) stack.pop();
    } else {
      const scopes = rule.name ? [...content, rule.name] : content;
      const captures = rule.kind === 'match' ? rule.captures : rule.beginCaptures;
      tokens.push(...paint(compiler, match, scopes, captures));
      if (rule.kind === 'begin' && stack.length < MAX_DEPTH) {
        const end = toJsRegExp(withBackReferences(rule.end, match));
        stack.push({
          patterns: rule.patterns,
          scopes,
          content: rule.contentName ? [...scopes, rule.contentName] : scopes,
          ...(end && { end }),
          endCaptures: rule.endCaptures,
        });
      }
    }
    const end = match.index + match[0].length;
    if (end > pos) {
      pos = end;
      still = 0;
    } else if (rule !== 'end' && rule.kind === 'match') {
      // An empty match changes nothing: step over a character.
      tokens.push({ start: pos, end: pos + 1, scopes: content });
      pos++;
    } else still++;
  }
  if (pos < line.length) {
    const top = stack[stack.length - 1]!;
    tokens.push({ start: pos, end: line.length, scopes: top.content ?? top.scopes });
  }
  return { tokens, stack };
}

/**
 * The match that starts first; at the same start the frame's end wins, then
 * the rules in order, as in the editor.
 */
function earliest(
  compiler: Compiler,
  search: LineSearch,
  frame: Frame,
  pos: number,
): { match: RegExpExecArray; rule: Rule | 'end' } | undefined {
  let best: { match: RegExpExecArray; rule: Rule | 'end' } | undefined;
  if (frame.end) {
    const match = search.exec(frame.end, pos);
    if (match) best = { match, rule: 'end' };
  }
  for (const rule of compiler.candidates(frame.patterns)) {
    if (best && best.match.index === pos) break;
    const match = search.exec(rule.regex, pos);
    if (match && (!best || match.index < best.match.index)) best = { match, rule };
  }
  return best;
}

/**
 * The match in `scopes` as non-overlapping tokens: each captured group adds
 * its name inside the groups that contain it, and a group with patterns has
 * its text tokenized with them, as a line of its own.
 */
function paint(
  compiler: Compiler,
  match: RegExpExecArray,
  scopes: readonly string[],
  captures: unknown,
): Token[] {
  const start = match.index;
  const end = start + match[0].length;
  if (end === start) return [];
  const layers: Token[] = [{ start, end, scopes }];
  if (isRecord(captures) && match.indices) {
    const groups: { start: number; end: number; name?: string; patterns: RawRule[] }[] = [];
    for (const [key, value] of Object.entries(captures)) {
      const range = match.indices[Number(key)];
      if (!/^\d+$/.test(key) || !range || range[1] <= range[0] || !isRecord(value)) continue;
      const name = typeof value['name'] === 'string' ? value['name'] : undefined;
      const patterns = rules(value['patterns']);
      if (name || patterns.length > 0)
        groups.push({ start: range[0], end: range[1], ...(name && { name }), patterns });
    }
    // Outer groups first, so each inner one finds the group it sits in.
    groups.sort((a, b) => a.start - b.start || b.end - a.end);
    for (const g of groups) {
      const outer = innermost(layers, g.start, g.end).scopes;
      const inside = g.name ? [...outer, g.name] : outer;
      layers.push({ start: g.start, end: g.end, scopes: inside });
      if (g.patterns.length === 0) continue;
      const text = match.input.slice(g.start, g.end);
      const sub = tokenizeLine(compiler, text, [{ patterns: g.patterns, scopes: inside }]);
      for (const t of sub.tokens)
        layers.push({ start: g.start + t.start, end: g.start + t.end, scopes: t.scopes });
    }
  }
  if (layers.length === 1) return layers;
  // Cut where any layer starts or ends; each piece takes the innermost layer over it.
  const cuts = [...new Set(layers.flatMap((l) => [l.start, l.end]))].sort((a, b) => a - b);
  const out: Token[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i]!;
    const to = cuts[i + 1]!;
    out.push({ start: from, end: to, scopes: innermost(layers, from, to).scopes });
  }
  return out;
}

/** The last layer laid over `from`..`to`; the first covers the whole match. */
function innermost(layers: readonly Token[], from: number, to: number): Token {
  for (let i = layers.length - 1; i > 0; i--) {
    const layer = layers[i]!;
    if (layer.start <= from && layer.end >= to) return layer;
  }
  return layers[0]!;
}

/** `\1` in an end pattern means the text begin captured, matched literally. */
function withBackReferences(end: string, begin: RegExpExecArray): string {
  return end.replace(/\\(\d+)/g, (whole: string, n: string) => {
    const text = begin[Number(n)];
    return text === undefined ? whole : text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
  });
}
