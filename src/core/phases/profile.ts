/** A phase profile as written in settings or the built-in table (SPEC §3.2.1). */
export interface PhaseProfileSpec {
  name: string;
  detect: string;
  phases: string[];
  rules: { match: string; phase: string }[];
  nestedPriority?: string[];
  containerPasses?: string;
  lookAhead?: number;
  restart?: RestartRule;
}

/** Detects a new pipeline run (SPEC §3.2.1 step 3b). */
export interface RestartRule {
  earlyUntil: string;
  lateFrom: string;
  confirm: number;
}

export interface PhaseRule {
  match: RegExp;
  phase: string;
}

export interface PhaseProfile {
  name: string;
  detect: RegExp;
  phases: string[];
  rules: PhaseRule[];
  nestedPriority: Set<string>;
  containerPasses: RegExp | undefined;
  lookAhead: number;
  restart: RestartRule | undefined;
}

export type CompileResult = { profile: PhaseProfile } | { error: string };

/** Validates and compiles a profile from settings; never throws. */
export function compileProfile(raw: unknown): CompileResult {
  if (!isRecord(raw)) return { error: 'a profile must be an object' };
  const name = raw['name'];
  if (typeof name !== 'string' || !name) return { error: 'missing "name"' };
  const fail = (message: string): CompileResult => ({ error: `profile "${name}": ${message}` });

  const phases = raw['phases'];
  if (!isStringArray(phases) || phases.length === 0) return fail('"phases" must list phase names');
  const known = new Set(phases);

  const detect = compileRegex(raw['detect']);
  if (!detect) return fail('"detect" must be a valid regex');

  const rawRules = raw['rules'];
  if (!Array.isArray(rawRules)) return fail('"rules" must be a list');
  const rules: PhaseRule[] = [];
  for (const rule of rawRules) {
    if (!isRecord(rule)) return fail('each rule must be an object');
    const match = compileRegex(rule['match']);
    const phase = rule['phase'];
    if (!match) return fail(`invalid rule regex ${JSON.stringify(rule['match'])}`);
    if (typeof phase !== 'string' || !known.has(phase)) {
      return fail(`rule phase ${JSON.stringify(phase)} is not in "phases"`);
    }
    rules.push({ match, phase });
  }

  const nestedPriority = raw['nestedPriority'] ?? [];
  if (!isStringArray(nestedPriority) || nestedPriority.some((p) => !known.has(p))) {
    return fail('"nestedPriority" must list phases from "phases"');
  }

  let containerPasses: RegExp | undefined;
  if (raw['containerPasses'] !== undefined) {
    containerPasses = compileRegex(raw['containerPasses']);
    if (!containerPasses) return fail('"containerPasses" must be a valid regex');
  }

  const lookAhead = raw['lookAhead'] ?? 3;
  if (typeof lookAhead !== 'number' || !Number.isInteger(lookAhead) || lookAhead < 1) {
    return fail('"lookAhead" must be an integer of at least 1');
  }

  let restart: PhaseProfile['restart'];
  const rawRestart = raw['restart'];
  if (rawRestart !== undefined) {
    if (!isRecord(rawRestart)) return fail('"restart" must be an object');
    const { earlyUntil, lateFrom, confirm } = rawRestart;
    if (typeof earlyUntil !== 'string' || !known.has(earlyUntil)) {
      return fail('"restart.earlyUntil" must be a phase');
    }
    if (typeof lateFrom !== 'string' || !known.has(lateFrom)) {
      return fail('"restart.lateFrom" must be a phase');
    }
    if (typeof confirm !== 'number' || !Number.isInteger(confirm) || confirm < 1) {
      return fail('"restart.confirm" must be an integer of at least 1');
    }
    restart = { earlyUntil, lateFrom, confirm };
  }

  return {
    profile: {
      name,
      detect,
      phases,
      rules,
      nestedPriority: new Set(nestedPriority),
      containerPasses,
      lookAhead,
      restart,
    },
  };
}

/** The first profile that applies; user profiles come first and replace built-ins by name. */
export function selectProfile(
  userProfiles: readonly PhaseProfile[],
  builtIns: readonly PhaseProfile[],
  passArgs: readonly string[],
): PhaseProfile | undefined {
  const userNames = new Set(userProfiles.map((p) => p.name));
  const candidates = [...userProfiles, ...builtIns.filter((p) => !userNames.has(p.name))];
  return candidates.find((p) => passArgs.some((arg) => p.detect.test(arg)));
}

function compileRegex(value: unknown): RegExp | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    return new RegExp(value);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}
