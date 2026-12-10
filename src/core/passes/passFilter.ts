import { scopeLabel } from '../dump/header';
import type { PassEntry } from './passEntries';

/** Space-separated terms that must all occur (case-insensitive) in arg, class name or scope. */
export function filterTerms(text: string): string[] {
  return text.toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesFilter(entry: PassEntry, terms: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const header = entry.primary.header;
  const haystack = [header.passArg, header.passName, scopeLabel(header.scope)]
    .join('\n')
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}
