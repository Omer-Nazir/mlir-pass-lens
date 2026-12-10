import * as vscode from 'vscode';
import type { Dump } from '../../core/dump/dump';
import { dumpFilePath } from '../../core/dump/loadSource';
import { diffBeforeAfter, diffWithPrevious } from '../compare/compareCommands';
import { openDump } from '../dumpDocuments';
import type { Session } from '../session';
import type { PassListElement } from './passListProvider';
import type { PassEntry } from '../../core/passes/passEntries';

function entryOf(element: PassListElement | undefined): PassEntry | undefined {
  return element?.kind === 'entry' ? element.entry : undefined;
}

/**
 * Entry commands take the clicked element from the tree; from the Command
 * Palette they act on the selected entry instead.
 */
export function registerPassListCommands(
  session: Session,
  view: vscode.TreeView<PassListElement>,
): vscode.Disposable[] {
  const withEntry =
    (action: (entry: PassEntry) => Promise<void>) => async (element?: PassListElement) => {
      const entry = entryOf(element) ?? entryOf(view.selection[0]);
      if (entry) await action(entry);
      else void vscode.window.showInformationMessage('Select a pass in the pass list first.');
    };
  const openAfter = withEntry((entry) => openDump(session, entry.after ?? entry.primary));
  return [
    // A click opens the After dump, or the Before when that is all there is.
    vscode.commands.registerCommand('mlirPassLens.openPass', openAfter),
    vscode.commands.registerCommand('mlirPassLens.openAfter', openAfter),
    vscode.commands.registerCommand(
      'mlirPassLens.openBefore',
      withEntry((entry) => openDump(session, entry.before ?? entry.primary)),
    ),
    vscode.commands.registerCommand(
      'mlirPassLens.diffWithPrevious',
      withEntry((entry) => diffWithPrevious(session, entry)),
    ),
    vscode.commands.registerCommand(
      'mlirPassLens.diffBeforeAfter',
      withEntry((entry) => diffBeforeAfter(session, entry)),
    ),
    vscode.commands.registerCommand(
      'mlirPassLens.revealInFile',
      withEntry((entry) => revealInFile(session, entry.primary)),
    ),
  ];
}

/** Opens the original file: at the header line of a single file, or the tree file itself. */
async function revealInFile(session: Session, dump: Dump): Promise<void> {
  const source = session.source;
  if (!source) return;
  const uri = vscode.Uri.file(dumpFilePath(source, dump));
  const line = dump.source.kind === 'range' ? dump.source.headerLine : 0;
  const position = new vscode.Position(line, 0);
  await vscode.window.showTextDocument(uri, {
    selection: new vscode.Range(position, position),
    preview: true,
  });
}
