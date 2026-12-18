import * as vscode from 'vscode';

/**
 * Says which ops lie between the chosen ones and asks to add them: without
 * them the group would feed an op and be fed by it. False when declined.
 */
export async function askAddBetween(labels: readonly string[]): Promise<boolean> {
  const answer = await vscode.window.showWarningMessage(
    `Grouping these nodes would make a cycle through ${labels.join(', ')}. Add ${
      labels.length === 1 ? 'it' : 'them'
    } to the group?`,
    { modal: true },
    'Add to Group',
  );
  return answer !== undefined;
}

/**
 * Asks for a group's name. The box starts empty (or with the name the user
 * gave, when renaming) and shows the default name greyed; Enter with nothing
 * typed gives an empty answer, which means that default. Undefined when cancelled.
 */
export function askGroupName(
  defaultName: string,
  renaming = false,
  current?: string,
): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    title: renaming ? 'Rename Group' : 'Group Name',
    placeHolder: defaultName,
    prompt: 'A name for the group; leave empty to name it after its last op',
    value: current,
  });
}
