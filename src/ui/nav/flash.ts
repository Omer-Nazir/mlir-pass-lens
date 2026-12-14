import * as vscode from 'vscode';
import { fadeLayers } from '../../core/nav/flash';

const PEAK = 0.32;
const LAYER_COUNT = 20;
const HOLD_MS = 250;
const STEP_MS = 25;

/**
 * Highlights lines briefly, fading out. Decorations can't animate, so the
 * highlight is a stack of translucent layers, one decoration type each,
 * taken off one at a time on a timer: each step is one change, so the fade
 * never blinks.
 */
export class Flash implements vscode.Disposable {
  private readonly layers = fadeLayers(PEAK, LAYER_COUNT).map((alpha) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      dark: { backgroundColor: `rgba(255, 255, 255, ${alpha})` },
      light: { backgroundColor: `rgba(0, 0, 0, ${alpha})` },
    }),
  );
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The editor flashing and how many layers it shows, from the first. */
  private shown: { editor: vscode.TextEditor; count: number } | undefined;

  /** Flashes `lines` in the editor; a flash still fading is cut short. */
  show(editor: vscode.TextEditor, lines: readonly number[]): void {
    this.stop();
    if (lines.length === 0) return;
    const ranges = lines.map((line) => new vscode.Range(line, 0, line, 0));
    for (const layer of this.layers) editor.setDecorations(layer, ranges);
    const shown = { editor, count: this.layers.length };
    this.shown = shown;
    const step = (): void => {
      shown.count--;
      editor.setDecorations(this.layers[shown.count]!, []);
      if (shown.count === 0) this.shown = undefined;
      else this.timer = setTimeout(step, STEP_MS);
    };
    this.timer = setTimeout(step, HOLD_MS);
  }

  private stop(): void {
    clearTimeout(this.timer);
    if (this.shown) {
      const { editor, count } = this.shown;
      for (const layer of this.layers.slice(0, count)) editor.setDecorations(layer, []);
    }
    this.shown = undefined;
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const layer of this.layers) layer.dispose();
  }
}
