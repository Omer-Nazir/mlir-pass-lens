import { dirname, join } from 'node:path';
import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { dumpLabel, dumpText, type DumpView } from './dumpDocuments';
import { errorText, type Session } from './session';

/**
 * Save Pass As: writes what opening the dump shows to a file the user picks,
 * starting next to the loaded dumps.
 */
export async function saveDumpAs(session: Session, dump: Dump, view: DumpView = {}): Promise<void> {
  const source = session.source;
  if (!source) return;
  const folder = source.kind === 'file' ? dirname(source.path) : source.path;
  const name = `${dumpLabel(session, dump)} (${dump.header.when}).mlir`.replace(
    /[<>:"/\\|?*]/g,
    '_',
  );
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(join(folder, name)),
    filters: { MLIR: ['mlir'] },
    title: 'Save Pass As',
  });
  if (!target) return;
  let text: string | undefined;
  try {
    text = await dumpText(session, dump, view);
    if (text === undefined) {
      void vscode.window.showErrorMessage('The operation was not found in this dump.');
      return;
    }
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
  } catch (error) {
    void vscode.window.showErrorMessage(`Could not save the pass: ${errorText(error)}`);
    return;
  }
  const open = await vscode.window.showInformationMessage(
    `Saved ${vscode.workspace.asRelativePath(target)}.`,
    'Open',
  );
  if (open) await vscode.window.showTextDocument(target);
}
