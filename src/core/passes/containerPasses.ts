import type { Dump } from '../dump/dump';
import type { PassEntry } from './passEntries';

/**
 * Marks entries whose pass argument names a container pass (SPEC §2.3,
 * §3.3), but only when some of its nested passes were dumped. Tree dumps
 * with number paths already know this from their paths. Without them, a
 * nested pass shows up as a dump between the container's Before and After,
 * or right before an After-only container (right after a Before-only one),
 * that isn't itself a container.
 */
export function markContainerPasses(
  entries: readonly PassEntry[],
  dumps: readonly Dump[],
  containerPasses: RegExp,
): void {
  const named = (dump: Dump | undefined): boolean =>
    dump !== undefined && !dump.isInput && containerPasses.test(dump.header.passArg);
  for (const entry of entries) {
    if (entry.isContainer || !named(entry.primary) || entry.primary.numberPath) continue;
    const { before, after } = entry;
    if (before && after) entry.isContainer = after.index - before.index > 1;
    else if (after) entry.isContainer = after.index > 0 && !named(dumps[after.index - 1]);
    else if (before)
      entry.isContainer = !named(dumps[before.index + 1]) && before.index + 1 < dumps.length;
  }
}
