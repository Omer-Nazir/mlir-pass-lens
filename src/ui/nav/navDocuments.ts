import * as vscode from 'vscode';
import { ReadOnlyFiles } from '../readOnlyFiles';
import type { NavView } from './navView';

export const NAV_SCHEME = 'mlir-pass-lens-nav';

/**
 * A view's number, the first segment of its path. Hover links name views
 * by it: VS Code percent-decodes command link arguments one extra time, so
 * a URI there would lose its escapes (`%2511` becomes the byte `%11`).
 */
export function viewNumber(uri: vscode.Uri): number {
  return Number(uri.path.split('/')[1]);
}

/** Read-only navigation documents, one per view. */
export class NavDocumentProvider extends ReadOnlyFiles {
  private readonly views = new Map<string, NavView>();

  /** `restore` makes a view from before a window reload again, if it can. */
  constructor(private readonly restore: (uri: vscode.Uri) => Promise<NavView | undefined>) {
    super(NAV_SCHEME);
  }

  add(view: NavView): void {
    this.views.set(view.uri.toString(), view);
  }

  remove(uri: vscode.Uri): void {
    this.views.delete(uri.toString());
  }

  get(uri: vscode.Uri): NavView | undefined {
    return this.views.get(uri.toString());
  }

  /** The view with this number, the first segment of its path. */
  byNumber(number: number): NavView | undefined {
    return this.all().find((view) => viewNumber(view.uri) === number);
  }

  all(): NavView[] {
    return [...this.views.values()];
  }

  /** Re-renders a view's document. */
  refresh(view: NavView): void {
    this.fileChanged(view.uri);
  }

  protected async textOf(uri: vscode.Uri): Promise<string> {
    const view = this.get(uri) ?? (await this.restore(uri));
    return (
      view?.rendered.text ?? '// This navigation view is closed, or its dump is no longer loaded.\n'
    );
  }
}
