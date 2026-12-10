import * as vscode from 'vscode';
import type { NavView } from './navView';

export const NAV_SCHEME = 'mlir-pass-lens-nav';

/** Read-only navigation documents, one per view. */
export class NavDocumentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly views = new Map<string, NavView>();

  add(view: NavView): void {
    this.views.set(view.uri.toString(), view);
  }

  remove(uri: vscode.Uri): void {
    this.views.delete(uri.toString());
  }

  get(uri: vscode.Uri): NavView | undefined {
    return this.views.get(uri.toString());
  }

  all(): NavView[] {
    return [...this.views.values()];
  }

  /** Re-renders a view's document. */
  refresh(view: NavView): void {
    this.changed.fire(view.uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.get(uri)?.rendered.text ?? '// This navigation view is closed.\n';
  }

  dispose(): void {
    this.changed.dispose();
  }
}
