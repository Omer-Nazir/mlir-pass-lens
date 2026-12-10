import type { Dump } from '../dump/dump';
import { assignPhases, type PhaseAssignment } from '../phases/assignPhases';
import { type PhaseProfile, selectProfile } from '../phases/profile';
import { markContainerPasses } from './containerPasses';
import { buildPassEntries, type PassEntry } from './passEntries';

export interface DumpAnalysis {
  entries: PassEntry[];
  /** Phases from the first profile that applies, if any. */
  phases: PhaseAssignment | undefined;
  /** The entry each Before or After dump belongs to. */
  entryOf: Map<Dump, PassEntry>;
}

/** Everything the pass list needs from a loaded source's dumps. */
export function analyzeDumps(
  dumps: readonly Dump[],
  userProfiles: readonly PhaseProfile[],
  builtInProfiles: readonly PhaseProfile[],
): DumpAnalysis {
  const entries = buildPassEntries(dumps);
  const passArgs = dumps.map((d) => d.header.passArg);
  const profile = selectProfile(userProfiles, builtInProfiles, passArgs);
  let phases: PhaseAssignment | undefined;
  if (profile) {
    phases = assignPhases(dumps, profile);
    // Containers named by the profile can only be judged once entries are paired.
    if (profile.containerPasses) markContainerPasses(entries, dumps, profile.containerPasses);
  }
  const entryOf = new Map<Dump, PassEntry>();
  for (const entry of entries) {
    if (entry.before) entryOf.set(entry.before, entry);
    if (entry.after) entryOf.set(entry.after, entry);
  }
  return { entries, phases, entryOf };
}
