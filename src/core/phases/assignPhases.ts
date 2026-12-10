import type { Dump } from '../dump/dump';
import type { PhaseProfile, PhaseRule } from './profile';

export const START_PHASE = 'start';

/** Why a dump got its phase, for the pass tooltip. */
export type PhaseReason =
  | { kind: 'rule'; rule: PhaseRule; passArg: string }
  | { kind: 'inherited' }
  /** A rule matched a later phase, but look-ahead held it back. */
  | { kind: 'heldBack'; rule: PhaseRule; passArg: string };

export interface DumpPhase {
  run: number;
  phase: string;
  reason: PhaseReason;
}

export interface PhaseAssignment {
  profile: PhaseProfile;
  runCount: number;
  /** Indexed by dump index. */
  byDump: DumpPhase[];
}

interface Candidate {
  phase: string;
  rule: PhaseRule;
  passArg: string;
}

interface Unit {
  dumps: Dump[];
  candidate: Candidate | undefined;
}

/** Assigns `(run, phase)` to every dump following SPEC §3.2.1. */
export function assignPhases(dumps: readonly Dump[], profile: PhaseProfile): PhaseAssignment {
  const order = new Map(profile.phases.map((p, i) => [p, i]));
  const rank = (phase: string): number => order.get(phase) ?? -1;
  const units = splitUnits(dumps).map((unitDumps) => ({
    dumps: unitDumps,
    candidate: unitCandidate(unitDumps, profile),
  }));

  const byDump: DumpPhase[] = new Array<DumpPhase>(dumps.length);
  let current = START_PHASE;
  let run = 1;

  units.forEach((unit, i) => {
    const candidate = unit.candidate;
    let reason: PhaseReason = { kind: 'inherited' };
    if (candidate) {
      const next = nextClassified(
        units,
        i,
        Math.max(profile.lookAhead, profile.restart?.confirm ?? 1),
      );
      if (isRestart(candidate, next, current, profile, rank)) {
        run++;
        current = candidate.phase;
        reason = { kind: 'rule', ...candidate };
      } else if (rank(candidate.phase) > rank(current)) {
        const ahead = next.slice(1, profile.lookAhead);
        if (ahead.every((c) => rank(c.phase) >= rank(candidate.phase))) {
          current = candidate.phase;
          reason = { kind: 'rule', ...candidate };
        } else {
          reason = { kind: 'heldBack', ...candidate };
        }
      } else if (candidate.phase === current) {
        reason = { kind: 'rule', ...candidate };
      }
    }
    for (const dump of unit.dumps) byDump[dump.index] = { run, phase: current, reason };
  });

  return { profile, runCount: run, byDump };
}

/**
 * One unit per top-level run in a tree folder (dumps sharing the first
 * number), otherwise one per dump. Dumps of a run are contiguous in
 * execution order.
 */
function splitUnits(dumps: readonly Dump[]): Dump[][] {
  const units: Dump[][] = [];
  let lastKey: number | undefined;
  for (const dump of dumps) {
    const key = dump.numberPath?.[0];
    const last = units[units.length - 1];
    if (key !== undefined && key === lastKey && last) last.push(dump);
    else units.push([dump]);
    lastKey = key;
  }
  return units;
}

function matchRule(dump: Dump, profile: PhaseProfile): Candidate | undefined {
  if (dump.isInput) return undefined;
  const passArg = dump.header.passArg;
  const rule = profile.rules.find((r) => r.match.test(passArg));
  return rule ? { phase: rule.phase, rule, passArg } : undefined;
}

function unitCandidate(dumps: readonly Dump[], profile: PhaseProfile): Candidate | undefined {
  const matches = dumps.map((d) => ({ dump: d, match: matchRule(d, profile) }));

  const priority = matches.find((m) => m.match && profile.nestedPriority.has(m.match.phase));
  if (priority?.match) return priority.match;

  // A unit of one dump without a number path is its own top-level dump.
  const top = matches.find((m) => (m.dump.numberPath?.length ?? 1) === 1);
  if (top?.match) return top.match;

  const votes = new Map<string, { count: number; first: Candidate }>();
  for (const m of matches) {
    if (!m.match || m === top) continue;
    const vote = votes.get(m.match.phase);
    if (vote) vote.count++;
    else votes.set(m.match.phase, { count: 1, first: m.match });
  }
  // Map iteration follows first appearance, so a strict `>` keeps the earliest on ties.
  let best: { count: number; first: Candidate } | undefined;
  for (const vote of votes.values()) if (!best || vote.count > best.count) best = vote;
  return best?.first;
}

/** Candidates of the next `count` classified units, starting at unit `from`. */
function nextClassified(units: readonly Unit[], from: number, count: number): Candidate[] {
  const result: Candidate[] = [];
  for (let i = from; i < units.length && result.length < count; i++) {
    const candidate = units[i]!.candidate;
    if (candidate) result.push(candidate);
  }
  return result;
}

function isRestart(
  candidate: Candidate,
  next: readonly Candidate[],
  current: string,
  profile: PhaseProfile,
  rank: (phase: string) => number,
): boolean {
  const restart = profile.restart;
  if (!restart || current === START_PHASE) return false;
  const early = (c: Candidate): boolean => rank(c.phase) <= rank(restart.earlyUntil);
  if (!early(candidate) || rank(current) < rank(restart.lateFrom)) return false;
  const confirming = next.slice(0, restart.confirm);
  return confirming.length === restart.confirm && confirming.every(early);
}
