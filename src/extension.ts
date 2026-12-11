import * as vscode from 'vscode';
import { StripLocations } from './ui/compare/stripLocations';
import { DUMP_SCHEME, DumpDocumentProvider } from './ui/dumpDocuments';
import { GraphPanels } from './ui/graph/graphPanels';
import { Navigation } from './ui/nav/navigation';
import { PassListView } from './ui/passList/passListView';
import { Session } from './ui/session';

/** Returned from activate for the integration test. */
export interface ExtensionApi {
  session: Session;
  passList: PassListView;
  navigation: Navigation;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const session = new Session();
  const passList = new PassListView(session, context.extensionUri);
  const navigation = new Navigation(session);
  const strip = new StripLocations();
  const documents = new DumpDocumentProvider(session, strip);
  const graphs = new GraphPanels(navigation, context.extensionUri);
  context.subscriptions.push(
    session,
    strip,
    documents,
    vscode.workspace.registerTextDocumentContentProvider(DUMP_SCHEME, documents),
    passList,
    navigation,
    graphs,
  );
  return { session, passList, navigation };
}

export function deactivate(): void {
  // Nothing to release: all disposables are owned by the extension context.
}
