import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { NavView } from '../nav/navView';

export const CODE_SCHEME = 'mlir-pass-lens-code';

/**
 * The code of the node last clicked in a graph, as a read-only document
 * beside it: one per view, its text replaced on each click. A document
 * rather than webview HTML, so it gets the editor's MLIR highlighting.
 */
export class CodeViewer implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly texts = new Map<string, string>();
  private readonly registration = vscode.workspace.registerTextDocumentContentProvider(
    CODE_SCHEME,
    this,
  );

  /** The view's code document: its number keeps it apart, its `.mlir` name gives the language. */
  uriOf(view: NavView): vscode.Uri {
    const [, number] = view.uri.path.split('/');
    return vscode.Uri.from({
      scheme: CODE_SCHEME,
      path: `/${number ?? ''}/Code · ${basename(view.uri.path)}`,
    });
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? '';
  }

  /**
   * Shows `text` as the view's code, in the tab group that already has it,
   * else in `column`; the keyboard stays where it was.
   */
  async show(view: NavView, text: string, column: vscode.ViewColumn): Promise<void> {
    const uri = this.uriOf(view);
    this.texts.set(uri.toString(), text);
    this.changed.fire(uri);
    const group = vscode.window.tabGroups.all.find((g) =>
      g.tabs.some(
        (t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri.toString(),
      ),
    );
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {
      viewColumn: group?.viewColumn ?? column,
      preserveFocus: true,
      preview: true,
    });
  }

  /** The view's graph closed: so does its code. */
  async close(view: NavView): Promise<void> {
    const uri = this.uriOf(view).toString();
    this.texts.delete(uri);
    const tabs = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri);
    if (tabs.length > 0) await vscode.window.tabGroups.close(tabs, true);
  }

  dispose(): void {
    this.registration.dispose();
    this.changed.dispose();
  }
}
