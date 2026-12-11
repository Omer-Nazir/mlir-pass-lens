import * as vscode from 'vscode';

/** Opacity of each step of the fade; the first is held longer, the rest follow quickly. */
const STEPS = [0.32, 0.26, 0.2, 0.14, 0.09, 0.05];
const HOLD_MS = 250;
const STEP_MS = 60;

/**
 * Highlights lines briefly, fading out. Decorations can't animate, so the
 * fade is a few decoration types of falling opacity, swapped on a timer.
 */
export class Flash implements vscode.Disposable {
  private readonly types = STEPS.map((alpha) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      dark: { backgroundColor: `rgba(255, 255, 255, ${alpha})` },
      light: { backgroundColor: `rgba(0, 0, 0, ${alpha})` },
    }),
  );
  private timer: ReturnType<typeof setTimeout> | undefined;
  private shown: { editor: vscode.TextEditor; step: number } | undefined;

  /** Flashes `lines` in the editor; a flash still fading is cut short. */
  show(editor: vscode.TextEditor, lines: readonly number[]): void {
    this.stop();
    if (lines.length === 0) return;
    const ranges = lines.map((line) => new vscode.Range(line, 0, line, 0));
    const step = (index: number): void => {
      if (this.shown) this.shown.editor.setDecorations(this.types[this.shown.step]!, []);
      const type = this.types[index];
      if (!type) {
        this.shown = undefined;
        return;
      }
      editor.setDecorations(type, ranges);
      this.shown = { editor, step: index };
      this.timer = setTimeout(() => step(index + 1), index === 0 ? HOLD_MS : STEP_MS);
    };
    step(0);
  }

  private stop(): void {
    clearTimeout(this.timer);
    if (this.shown) this.shown.editor.setDecorations(this.types[this.shown.step]!, []);
    this.shown = undefined;
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const type of this.types) type.dispose();
  }
}
