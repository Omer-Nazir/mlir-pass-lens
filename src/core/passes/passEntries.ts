import type { Dump } from '../dump/dump';

/** One pass run: a Before and/or After dump. */
export interface PassEntry {
  /** Running index in execution order, from 1; 0 for the input IR. */
  order: number;
  before: Dump | undefined;
  after: Dump | undefined;
  /** The dump that opens on click: the After, else the Before. */
  primary: Dump;
  /** The After dump of the nearest earlier pass with the identical scope. */
  previous: Dump | undefined;
  /**
   * Paired: Before equals After. After only: equals the previous After of
   * the same scope. Before only: the source has After dumps, so this pass
   * printed none because it changed nothing.
   */
  unchanged: boolean;
  /** Only repeats the effect of passes nested in it (SPEC §3.3). */
  isContainer: boolean;
}

/**
 * Pairs Before/After dumps into entries in execution order. A Before pairs
 * with the next After of the same pass and scope unless another Before of
 * that pass and scope comes first. A paired entry sits where its After is,
 * so a container's entry follows its nested passes as in an after-only dump.
 */
export function buildPassEntries(dumps: readonly Dump[]): PassEntry[] {
  const pendingBefore = new Map<string, Dump>();
  const pairedWith = new Map<Dump, Dump>();
  for (const dump of dumps) {
    if (dump.isInput) continue;
    const key = pairKey(dump);
    if (dump.header.when === 'Before') {
      pendingBefore.set(key, dump);
    } else {
      const before = pendingBefore.get(key);
      if (before) {
        pairedWith.set(dump, before);
        pendingBefore.delete(key);
      }
    }
  }

  const pairedBefores = new Set(pairedWith.values());
  // With After dumps in the source (e.g. -after-change plus -before-all), a
  // pass with only a Before printed no After because it changed nothing.
  const hasAfters = dumps.some((d) => !d.isInput && d.header.when === 'After');
  const lastAfter = new Map<string, Dump>();
  const entries: PassEntry[] = [];
  let order = 1;
  for (const dump of dumps) {
    if (pairedBefores.has(dump)) continue;
    const isAfter = dump.header.when === 'After';
    const before = isAfter ? pairedWith.get(dump) : dump;
    const after = isAfter ? dump : undefined;
    // The input dump comes first, so it never has a Before or a previous dump.
    const previous = lastAfter.get(dump.scopeKey);
    const baseline = before ?? previous;
    entries.push({
      order: dump.isInput ? 0 : order++,
      before,
      after,
      primary: dump,
      previous,
      unchanged: after ? baseline?.fingerprint === after.fingerprint : hasAfters && !dump.isInput,
      isContainer: dump.isContainer || (before?.isContainer ?? false),
    });
    if (after) lastAfter.set(dump.scopeKey, after);
  }
  return entries;
}

function pairKey(dump: Dump): string {
  return `${dump.header.passName}\u0000${dump.header.passArg}\u0000${dump.scopeKey}`;
}
