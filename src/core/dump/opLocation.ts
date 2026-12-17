import { matchingParen } from './locations';

const ALIAS_DEF = /^\s*(#loc\d*)\s*=\s*loc\(/;
const ALIAS_USE = /#loc\d*\b/g;
/** Aliases name aliases rarely more than a few deep; a cycle is broken IR. */
const MAX_DEPTH = 8;

/**
 * Where a dump's ops come from, as `--mlir-print-debuginfo` prints it: each
 * op's `loc(...)`, with `#loc` aliases resolved, so two dumps of the same
 * source name an op the same way whatever their alias numbering.
 */
export class OpLocations {
  private readonly aliases = new Map<string, string>();

  constructor(private readonly lines: readonly string[]) {
    for (const line of lines) {
      const def = ALIAS_DEF.exec(line);
      if (!def) continue;
      const open = def[0].length - 1;
      const close = matchingParen(line, open);
      if (close > open) this.aliases.set(def[1]!, line.slice(open + 1, close).trim());
    }
  }

  /**
   * The location an op's last line ends with (an op with regions prints it
   * after the closing brace); undefined without one, or if it is unknown,
   * which says nothing about where the op comes from.
   */
  of(endLine: number): string | undefined {
    const line = this.lines[endLine];
    if (line === undefined) return undefined;
    let at = line.lastIndexOf('loc(');
    // `loc(` inside a longer name (`myloc(`) is not a location.
    while (at > 0 && /[\w$.#]/.test(line[at - 1]!)) at = line.lastIndexOf('loc(', at - 1);
    if (at < 0) return undefined;
    const close = matchingParen(line, at + 3);
    if (close < 0) return undefined;
    const location = this.resolve(line.slice(at + 4, close).trim());
    return location === 'unknown' ? undefined : location;
  }

  private resolve(text: string): string {
    let resolved = text;
    for (let depth = 0; depth < MAX_DEPTH && ALIAS_USE.test(resolved); depth++) {
      ALIAS_USE.lastIndex = 0;
      resolved = resolved.replace(ALIAS_USE, (name) => this.aliases.get(name) ?? name);
    }
    ALIAS_USE.lastIndex = 0;
    return resolved;
  }
}
