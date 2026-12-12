import { type Scope, scopeLabel } from '../dump/header';

/** A dump in pass order, as far as stepping to a neighbour cares. */
export interface PassStep {
  /** Enclosing scopes, outermost first; empty for the top-level op. */
  scopePath: readonly Scope[];
  /** Not stopped at: it changed nothing, or only repeats nested passes. */
  skip: boolean;
}

/**
 * Whether two dumps can show the same op: one ran on the other's op or on
 * an op inside it (a module and a function in it), never two siblings.
 */
export function relatedScopes(a: readonly Scope[], b: readonly Scope[]): boolean {
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  return shorter.every((scope, i) => scopeLabel(scope) === scopeLabel(longer[i]));
}

/**
 * The nearest of `count` steps after (`1`) or before (`-1`) `from` that is
 * not skipped and can show its op. Steps are asked for only as the walk
 * reaches them: telling whether one changed can mean hashing its text.
 */
export function neighbourPass(
  count: number,
  stepAt: (index: number) => PassStep,
  from: number,
  direction: 1 | -1,
): number | undefined {
  if (from < 0 || from >= count) return undefined;
  const here = stepAt(from).scopePath;
  for (let i = from + direction; i >= 0 && i < count; i += direction) {
    const step = stepAt(i);
    if (relatedScopes(here, step.scopePath) && !step.skip) return i;
  }
  return undefined;
}
