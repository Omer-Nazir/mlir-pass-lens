import * as vscode from 'vscode';
import { IREE_PROFILE } from '../core/phases/ireeProfile';
import { compileProfile, type PhaseProfile } from '../core/phases/profile';
import { readSetting } from './settings';

const builtIns: PhaseProfile[] = [IREE_PROFILE].map((spec) => {
  const result = compileProfile(spec);
  // Built-in profiles are fixed data, checked by unit tests.
  if ('error' in result) throw new Error(`Built-in phase profile is invalid: ${result.error}`);
  return result.profile;
});

export function builtInProfiles(): readonly PhaseProfile[] {
  return builtIns;
}

const warned = new Set<string>();

/** User profiles from settings; each distinct invalid profile is skipped with one warning. */
export function userProfiles(): PhaseProfile[] {
  const raw = readSetting<unknown>('phaseProfiles', []);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((spec) => {
    const result = compileProfile(spec);
    if ('profile' in result) return [result.profile];
    if (!warned.has(result.error)) {
      warned.add(result.error);
      void vscode.window.showWarningMessage(`Ignoring phase profile: ${result.error}`);
    }
    return [];
  });
}
