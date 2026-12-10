import * as vscode from 'vscode';
import { DUMP_SCHEME, DumpDocumentProvider } from './ui/dumpDocuments';
import { PassListView } from './ui/passList/passListView';
import { Session } from './ui/session';

/** Returned from activate for the integration test. */
export interface ExtensionApi {
  session: Session;
  passList: PassListView;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const session = new Session();
  const passList = new PassListView(session);
  context.subscriptions.push(
    session,
    vscode.workspace.registerTextDocumentContentProvider(
      DUMP_SCHEME,
      new DumpDocumentProvider(session),
    ),
    passList,
  );
  return { session, passList };
}

export function deactivate(): void {
  // Nothing to release: all disposables are owned by the extension context.
}
