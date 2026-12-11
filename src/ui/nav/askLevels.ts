import * as vscode from 'vscode';
import type { BadgeWay } from '../../core/nav/actions';

/** Asks how many levels deep Expand Levels goes; undefined when cancelled. */
export async function askLevels(way: BadgeWay): Promise<number | undefined> {
  const answer = await vscode.window.showInputBox({
    title: way === 'producers' ? 'Expand Producers' : 'Expand Consumers',
    prompt: 'How many levels deep',
    validateInput: (text) =>
      levelsOf(text) === undefined ? 'Enter a whole number, 1 or more' : undefined,
  });
  return answer === undefined ? undefined : levelsOf(answer);
}

function levelsOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const levels = Number(trimmed);
  return levels >= 1 ? levels : undefined;
}
