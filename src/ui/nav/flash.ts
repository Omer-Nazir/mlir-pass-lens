import * as vscode from 'vscode';

const PEAK = 0.32;
const STEP_COUNT = 20;
/** Opacity of each step of the fade, falling evenly from the peak; the first is held longer. */
const STEPS = Array.from({ length: STEP_COUNT }, (_, i) => PEAK * (1 - i / STEP_COUNT));
const HOLD_MS = 250;
const STEP_MS = 25;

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
