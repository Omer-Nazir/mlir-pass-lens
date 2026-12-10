import * as vscode from 'vscode';
import { DUMP_SCHEME, DumpDocumentProvider } from './ui/dumpDocuments';
import { registerPassListCommands } from './ui/passList/passListCommands';
import { DimmedEntryDecorations, PassListProvider } from './ui/passList/passListProvider';
import { Session } from './ui/session';

export function activate(context: vscode.ExtensionContext): void {
  const session = new Session();
  const passList = new PassListProvider(session);
  const view = vscode.window.createTreeView('mlirPassLens.passList', {
    treeDataProvider: passList,
    canSelectMany: true,
    showCollapseAll: false,
  });
  const updateView = (): void => {
    passList.refresh();
    view.description = passList.hiddenCount > 0 ? `${passList.hiddenCount} unchanged hidden` : '';
    void vscode.commands.executeCommand('setContext', 'mlirPassLens.loaded', !!session.source);
  };

  context.subscriptions.push(
    session,
    view,
    session.onDidChange(updateView),
    vscode.workspace.registerTextDocumentContentProvider(
      DUMP_SCHEME,
      new DumpDocumentProvider(session),
    ),
    vscode.window.registerFileDecorationProvider(new DimmedEntryDecorations()),
    ...registerPassListCommands(session, view),
  );
}

export function deactivate(): void {
  // Nothing to release: all disposables are owned by the extension context.
}
