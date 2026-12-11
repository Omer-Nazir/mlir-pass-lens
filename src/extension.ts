import * as vscode from 'vscode';
import { StripLocations } from './ui/compare/stripLocations';
import { DUMP_SCHEME, DumpDocumentProvider } from './ui/dumpDocuments';
import { RecentDumps } from './ui/recentDumps';
import { GraphPanels } from './ui/graph/graphPanels';
import { Navigation } from './ui/nav/navigation';
import { PassListView } from './ui/passList/passListView';
import { Session } from './ui/session';

/** Returned from activate for the integration test. */
export interface ExtensionApi {
  session: Session;
  passList: PassListView;
  navigation: Navigation;
  graphs: GraphPanels;
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
  const session = new Session();
  const recent = new RecentDumps(context.globalState, context.workspaceState, session);
  const passList = new PassListView(session, context.extensionUri, recent);
  const navigation = new Navigation(session);
  const strip = new StripLocations();
  const documents = new DumpDocumentProvider(session, strip);
  const graphs = new GraphPanels(navigation, context.extensionUri);
  context.subscriptions.push(
    session,
    recent,
    strip,
    documents,
    vscode.workspace.registerTextDocumentContentProvider(DUMP_SCHEME, documents),
    passList,
    navigation,
    graphs,
  );
  return { session, passList, navigation, graphs };
}

export function deactivate(): void {
  // Nothing to release: all disposables are owned by the extension context.
}
