import * as vscode from 'vscode';
import { IREE_PROFILE } from '../core/phases/ireeProfile';
import { compileProfile, type PhaseProfile } from '../core/phases/profile';

const builtIns: PhaseProfile[] = [IREE_PROFILE].flatMap((spec) => {
  const result = compileProfile(spec);
  return 'profile' in result ? [result.profile] : [];
});

export function builtInProfiles(): readonly PhaseProfile[] {
  return builtIns;
}

/** User profiles from settings; invalid ones are skipped with one warning each. */
export function userProfiles(): PhaseProfile[] {
  const raw = vscode.workspace.getConfiguration('mlirPassLens').get<unknown[]>('phaseProfiles');
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((spec) => {
    const result = compileProfile(spec);
    if ('profile' in result) return [result.profile];
    void vscode.window.showWarningMessage(`Ignoring phase profile: ${result.error}`);
    return [];
  });
}
