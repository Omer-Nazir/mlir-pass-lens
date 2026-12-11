import * as vscode from 'vscode';
import { gapFolded } from '../../core/nav/foldState';

interface FoldGap {
  /** The fold's first line (stays on screen) and its last line. */
  line: number;
  end: number;
}

/** Quiet time before stale fold ranges are removed. */
const CLEANUP_DELAY_MS = 1500;

/**
 * The folds of one navigation view's editor (gaps are folded by
 * default). It uses manual fold ranges, which apply at once; a folding
 * provider plus `editor.fold` would wait for VS Code to re-query the
 * provider (~300 ms) on every change. Removing a manual range makes the
 * next create wait for a fold recompute (~300 ms) too, so a gap that goes
 * away is only unfolded and kept in a pool, removed when the view is idle. Unchanged gaps are left alone,
 * so a gap the user opened stays open. VS Code exposes no fold state, so
 * this mirrors what the extension did, and learns which gaps the user opened
 * or closed from the lines on screen.
 */
export class GapFolds implements vscode.Disposable {
  private folded = new Map<string, FoldGap>();
  private stale = new Map<string, FoldGap>();
  /** Gaps last seen open on screen; a gap is folded when created. */
  private open = new Set<string>();
  /** The editor's folds may not match `folded` (text changed, or edited while inactive). */
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The editor the folds were made in; another editor for the same document starts over. */
  private editor: vscode.TextEditor | undefined;

  /** `enqueue` runs a task after the view's pending changes, so cleanup never interleaves with them. */
  constructor(private readonly enqueue: (task: () => Promise<void>) => Promise<void>) {}

  /** The editor's folds can no longer be trusted; the next sync starts over. */
  invalidate(): void {
    this.dirty = true;
  }

  /** Removes every fold this view made (before its text changes). */
  async clear(editor: vscode.TextEditor): Promise<void> {
    if (this.folded.size > 0 || this.stale.size > 0 || this.dirty) {
      const last = editor.document.lineCount - 1;
      await withSelections(
        editor,
        [new vscode.Selection(0, 0, last, editor.document.lineAt(last).text.length)],
        'editor.removeManualFoldingRanges',
      );
    }
    this.folded.clear();
    this.stale.clear();
    this.open.clear();
    this.dirty = false;
  }

  /** Makes the active editor's folds match `gaps`. */
  async sync(editor: vscode.TextEditor, gaps: readonly FoldGap[]): Promise<void> {
    if (editor !== this.editor) {
      // A new editor (tab reopened or moved) has none of the folds made in the old one.
      this.editor = editor;
      this.folded.clear();
      this.stale.clear();
      this.open.clear();
    }
    if (this.dirty) await this.clear(editor);
    // VS Code opens a fold to reveal a cursor inside it; after a text swap the
    // old cursor can land on a gap's hidden lines, so park it on the gap's line.
    const parked = editor.selections.map((s) => {
      const g = gaps.find((g) => s.active.line > g.line && s.active.line <= g.end);
      return g ? atLine(g.line) : s;
    });
    if (parked.some((s, i) => s !== editor.selections[i])) editor.selections = parked;
    const wanted = new Map(gaps.map((g) => [key(g), g]));
    const gone = [...this.folded].filter(([k]) => !wanted.has(k));
    if (gone.length > 0) {
      await withSelections(
        editor,
        gone.map(([, g]) => atLine(g.line)),
        'editor.unfold',
        { levels: 1 },
      );
      for (const [k, g] of gone) this.stale.set(k, g);
    }
    // Always create, never refold a pooled range: VS Code resolves overlapping
    // and same-start manual ranges correctly on create, while `editor.fold` on
    // a shared start line may pick the wrong range.
    const created = [...wanted].filter(([k]) => !this.folded.has(k));
    for (const [k] of created) {
      this.stale.delete(k);
      this.open.delete(k);
    }
    for (const k of this.open) if (!wanted.has(k)) this.open.delete(k);
    if (created.length > 0) {
      const doc = editor.document;
      const lineEnd = (line: number) => doc.lineAt(Math.min(line, doc.lineCount - 1)).text.length;
      await withSelections(
        editor,
        created.map(([, g]) => new vscode.Selection(g.line, 0, g.end, lineEnd(g.end))),
        'editor.createFoldingRangeFromSelection',
      );
    }
    this.folded = wanted;
    if (this.stale.size > 0) this.scheduleCleanup(editor);
  }

  /**
   * Updates which gaps are open from the lines on screen (the user can fold
   * and unfold by hand); returns whether that changed.
   */
  observe(editor: vscode.TextEditor): boolean {
    if (editor !== this.editor || this.dirty) return false;
    const onScreen = editor.visibleRanges.map((r) => ({ start: r.start.line, end: r.end.line }));
    const lastLine = editor.document.lineCount - 1;
    let changed = false;
    for (const [k, g] of this.folded) {
      const folded = gapFolded(g, onScreen, lastLine);
      if (folded === undefined || folded !== this.open.has(k)) continue;
      if (folded) this.open.delete(k);
      else this.open.add(k);
      changed = true;
    }
    return changed;
  }

  /** The gaps that are folded, as far as is known: the ones a summary belongs on. */
  closed<G extends FoldGap>(gaps: readonly G[]): G[] {
    return gaps.filter((g) => !this.open.has(key(g)));
  }

  /** The editor became active again: finish a cleanup that had to wait. */
  resume(editor: vscode.TextEditor): void {
    if (editor === this.editor && !this.dirty && this.stale.size > 0) this.scheduleCleanup(editor);
  }

  private scheduleCleanup(editor: vscode.TextEditor): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.enqueue(async () => {
        if (editor !== vscode.window.activeTextEditor || this.dirty) return;
        // A range starting on a current gap's line would take that gap's fold with it.
        const busy = new Set([...this.folded.values()].map((g) => g.line));
        const removable = [...this.stale].filter(([, g]) => !busy.has(g.line));
        if (removable.length === 0) return;
        await withSelections(
          editor,
          removable.map(([, g]) => atLine(g.line)),
          'editor.removeManualFoldingRanges',
        );
        for (const [k] of removable) this.stale.delete(k);
      });
    }, CLEANUP_DELAY_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}

function key(gap: FoldGap): string {
  return `${gap.line}:${gap.end}`;
}

function atLine(line: number): vscode.Selection {
  return new vscode.Selection(line, 0, line, 0);
}

/** Fold commands act on the selections: run one on temporary selections, then restore the user's. */
async function withSelections(
  editor: vscode.TextEditor,
  selections: vscode.Selection[],
  command: string,
  args?: object,
): Promise<void> {
  const saved = editor.selections;
  editor.selections = selections;
  try {
    await vscode.commands.executeCommand(command, args);
  } finally {
    editor.selections = saved;
  }
}
