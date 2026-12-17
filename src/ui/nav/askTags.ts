import * as vscode from 'vscode';
import { parseTags } from '../../core/nav/tags';

/**
 * Asks for a node's tags: new ones to add, or (with `current`) all of them,
 * to edit. Commas separate several. Undefined when cancelled; an empty edit
 * takes the tags away.
 */
export async function askTags(
  label: string,
  current?: readonly string[],
): Promise<string[] | undefined> {
  const editing = current !== undefined;
  const answer = await vscode.window.showInputBox({
    title: editing ? `Edit Tags of ${label}` : `Add Tag to ${label}`,
    prompt: editing
      ? 'Tags, separated by commas; leave empty to remove them all'
      : 'A tag, or several separated by commas',
    value: current?.join(', '),
    validateInput: (text) =>
      // Adding nothing is a mistake; an empty edit is how tags are removed.
      !editing && parseTags(text).length === 0 ? 'Enter a tag' : undefined,
  });
  return answer === undefined ? undefined : parseTags(answer);
}
