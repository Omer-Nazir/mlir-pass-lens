import { type Dump, scopePathKey } from '../dump/dump';
import type { Scope } from '../dump/header';
import type { PassEntry } from './passEntries';

/** What to put on the left of Diff with Previous (SPEC §4). */
export type DiffBaseline =
  | { kind: 'dump'; dump: Dump }
  /** No earlier dump of the same scope: extract the op at `path` from an enclosing one. */
  | { kind: 'extract'; dump: Dump; path: Scope[] };

export function findDiffBaseline(
  entry: PassEntry,
  dumps: readonly Dump[],
): DiffBaseline | undefined {
  if (entry.previous) return { kind: 'dump', dump: entry.previous };
  const target = entry.primary.scopePath;
  if (target.length === 0) return undefined;
  for (let i = entry.primary.index - 1; i >= 0; i--) {
    const dump = dumps[i]!;
    if (dump.header.when !== 'After') continue;
    const path = pathInside(dump.scopePath, target);
    if (path) return { kind: 'extract', dump, path };
  }
  return undefined;
}

/**
 * The scopes leading from `outer` down to `inner` when `outer` encloses it.
 * Tree folders give full scope paths (a proper prefix encloses). Single files
 * know only one scope per dump: the top-level op (no scope, or a
 * symbol-less `builtin.module`) encloses everything else.
 */
function pathInside(outer: readonly Scope[], inner: readonly Scope[]): Scope[] | undefined {
  if (outer.length < inner.length) {
    const prefix = inner.slice(0, outer.length);
    if (scopePathKey(prefix) === scopePathKey(outer)) return inner.slice(outer.length);
  }
  const top = outer.length === 1 && outer[0]!.opName === 'builtin.module' && !outer[0]!.symbol;
  if (top && inner.length === 1 && scopePathKey(inner) !== scopePathKey(outer)) return [...inner];
  return undefined;
}
