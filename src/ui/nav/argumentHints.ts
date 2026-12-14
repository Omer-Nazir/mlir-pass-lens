import * as vscode from 'vscode';
import type { HoverPosition } from './navHover';
import { type NavDocumentProvider, viewNumber } from './navDocuments';

/**
 * Region argument labels (`%in: f32 ← %3`) as inlay hints: unlike decoration
 * text, a hint can be clicked. Ctrl+click on one goes to definition from its
 * argument, which shows the operand it stands for (revealing it if hidden),
 * as F12 or Ctrl+click on the argument does. VS Code runs a hint's command
 * only on Ctrl+click; hovering it offers the command as a link too.
 */
export class ArgumentHints implements vscode.InlayHintsProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.changed.event;

  constructor(private readonly documents: NavDocumentProvider) {}

  /** Asks VS Code for the hints again: a view's rendering changed. */
  refresh(): void {
    this.changed.fire();
  }

  provideInlayHints(doc: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    const view = this.documents.get(doc.uri);
    // An older rendering's lines don't match the document: wait for the new text.
    if (!view?.shows(doc)) return [];
    const number = viewNumber(view.uri);
    return view.styles.argumentLabels
      .filter((l) => range.start.line <= l.line && l.line <= range.end.line)
      .map((l) => {
        const at: HoverPosition = { view: number, line: l.line, character: l.argument };
        const part = new vscode.InlayHintLabelPart(l.text);
        part.command = {
          title: 'Go to Definition',
          command: 'mlirPassLens.goToDefinitionAt',
          arguments: [at],
        };
        const hint = new vscode.InlayHint(new vscode.Position(l.line, l.column), [part]);
        hint.paddingLeft = true;
        return hint;
      });
  }

  dispose(): void {
    this.changed.dispose();
  }
}
