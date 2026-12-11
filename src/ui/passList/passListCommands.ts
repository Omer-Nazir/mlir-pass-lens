import * as vscode from 'vscode';
import type { Dump } from '../../core/dump/dump';
import { dumpFilePath } from '../../core/dump/loadSource';
import { compareEntries, diffBeforeAfter, diffWithPrevious } from '../compare/compareCommands';
import { setContext } from '../contextKeys';
import { openDump, shownDump } from '../dumpDocuments';
import { saveDumpAs } from '../saveDump';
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
  // Select for Compare marks an entry of the current load; loading or reloading forgets it.
  let marked: PassEntry | undefined;
  let markedGeneration = session.generation;
  const setMarked = (entry: PassEntry | undefined): void => {
    marked = entry;
    markedGeneration = session.generation;
    void setContext('mlirPassLens.compareMarked', entry !== undefined);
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
      'mlirPassLens.compareSelected',
      async (element?: PassListElement, selected?: readonly PassListElement[]) => {
        const entries = (selected ?? view.selection).map(entryOf).filter(isDefined);
        if (entries.length !== 2) {
          void vscode.window.showInformationMessage('Select exactly two passes to compare.');
          return;
        }
        await compareEntries(session, entries[0]!, entries[1]!);
      },
    ),
    vscode.commands.registerCommand(
      'mlirPassLens.selectForCompare',
      withEntry(async (entry) => setMarked(entry)),
    ),
    vscode.commands.registerCommand(
      'mlirPassLens.compareWithSelected',
      withEntry(async (entry) => {
        if (!marked) {
          void vscode.window.showInformationMessage('Use Select for Compare on a pass first.');
          return;
        }
        await compareEntries(session, marked, entry);
      }),
    ),
    session.onDidChange(() => {
      // Regrouping (a profile edit) keeps the dumps; only a load or reload replaces them.
      if (session.generation !== markedGeneration) setMarked(undefined);
    }),
    vscode.commands.registerCommand(
      'mlirPassLens.revealInFile',
      withEntry((entry) => revealInFile(session, entry.primary)),
    ),
    // From the pass list: the pass's main dump, as a click opens it. From a
    // dump's editor (its title bar, or the palette with it active): that dump.
    vscode.commands.registerCommand(
      'mlirPassLens.savePass',
      async (arg?: PassListElement | vscode.Uri) => {
        const uri =
          arg instanceof vscode.Uri
            ? arg
            : arg === undefined
              ? vscode.window.activeTextEditor?.document.uri
              : undefined;
        const shown = uri && shownDump(session, uri);
        if (shown) return saveDumpAs(session, shown.dump, shown.view);
        if (arg instanceof vscode.Uri) return;
        await withEntry((entry) => saveDumpAs(session, entry.after ?? entry.primary))(arg);
      },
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

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
