import * as vscode from 'vscode';
import { planFolds } from '../../core/nav/foldPlan';
import { gapFolded } from '../../core/nav/foldState';

interface FoldGap {
  /** The fold's first line (stays on screen) and its last line. */
  line: number;
  end: number;
}

/** Quiet time before stale fold ranges are removed. */
const CLEANUP_DELAY_MS = 1500;
/** Time VS Code gets to restore a returning editor's folds (it takes ~300 ms). */
const RESTORE_WAIT_MS = 600;

/**
 * The folds of one navigation view's editor (gaps are folded by
 * default). It uses manual fold ranges, which apply at once; a folding
 * provider plus `editor.fold` would wait for VS Code to re-query the
 * provider (~300 ms) on every change. Removing a manual range makes the
 * next create wait for a fold recompute (~300 ms) too, so a gap that goes
 * away is only unfolded and kept in a pool, removed when the view is idle.
 * Unchanged gaps are left alone, so a gap the user opened stays open. VS
 * Code exposes no fold state, so this mirrors what the extension did, and
 * learns which gaps the user opened or closed from the lines on screen.
 */
export class GapFolds implements vscode.Disposable {
  private folded = new Map<string, FoldGap>();
  private stale = new Map<string, FoldGap>();
  /** Gaps last seen open on screen; a gap is folded when created. */
  private open = new Set<string>();
  /** The editor's folds may not match `folded` (text changed, or edited while inactive). */
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Waiting for VS Code to restore the folds of an editor the user came back to. */
  private restoring = false;
  private restoreTimer: ReturnType<typeof setTimeout> | undefined;
  /** The folds were made before a window reload; no editor has shown them since. */
  private reloaded = false;
  /** The editor the folds were made in; another editor for the same document starts over. */
  private editor: vscode.TextEditor | undefined;

  /** `enqueue` runs a task after the view's pending changes, so cleanup never interleaves with them. */
  constructor(private readonly enqueue: (task: () => Promise<void>) => Promise<void>) {}

  /** The editor's folds can no longer be trusted; the next sync starts over. */
  invalidate(): void {
    this.dirty = true;
  }

  /**
   * The view is from before a window reload, with these gaps folded: VS Code
   * brings the folds back with its editor, as for a tab the user returns to.
   * Making them at once would also lose the cursor, which it restores last.
   */
  expectRestored(gaps: readonly FoldGap[]): void {
    this.folded = new Map(gaps.map((g) => [key(g), g]));
    this.reloaded = true;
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
    this.restoring = false;
  }

  /** Makes the active editor's folds match `gaps`. */
  async sync(editor: vscode.TextEditor, gaps: readonly FoldGap[]): Promise<void> {
    if (editor !== this.editor) {
      // Coming back to the tab gives a new editor whose folds VS Code
      // restores a moment later; making them again meanwhile flickers. Keep
      // the record and check it once the restore has had time.
      const returning = (this.editor !== undefined || this.reloaded) && !this.dirty;
      this.editor = editor;
      if (returning) this.awaitRestore(editor);
      else {
        this.folded.clear();
        this.stale.clear();
        this.open.clear();
      }
    }
    if (this.dirty) await this.clear(editor);
    // VS Code opens a fold to reveal a cursor inside it; after a text swap the
    // old cursor can land on a gap's hidden lines, so park it on the gap's line.
    const parked = editor.selections.map((s) => {
      const g = gaps.find((g) => s.active.line > g.line && s.active.line <= g.end);
      return g ? atLine(g.line) : s;
    });
    if (parked.some((s, i) => s !== editor.selections[i])) editor.selections = parked;
    const plan = planFolds([...this.folded.values()], [...this.stale.values()], gaps);
    if (plan.create.length > 0) {
      const doc = editor.document;
      const last = doc.lineCount - 1;
      const lineEnd = (line: number) => doc.lineAt(Math.min(line, last)).text.length;
      // From the end of the gap's first line to the start of the line after
      // it (a selection ending at column 0 leaves that line out): the
      // selection, momentarily visible, covers no text on screen.
      const selection = (g: FoldGap) =>
        g.end < last
          ? new vscode.Selection(g.end + 1, 0, g.line, lineEnd(g.line))
          : new vscode.Selection(g.end, lineEnd(g.end), g.line, lineEnd(g.line));
      await withSelections(
        editor,
        plan.create.map(selection),
        'editor.createFoldingRangeFromSelection',
      );
    }
    if (plan.unfold.length > 0) {
      await vscode.commands.executeCommand('editor.unfold', {
        levels: 1,
        selectionLines: plan.unfold.map((g) => g.line),
      });
    }
    this.stale = new Map([...plan.stale, ...plan.unfold].map((g) => [key(g), g]));
    const wanted = new Map(gaps.map((g) => [key(g), g]));
    for (const g of plan.create) this.open.delete(key(g));
    for (const k of this.open) if (!wanted.has(k)) this.open.delete(k);
    this.folded = wanted;
    if (this.stale.size > 0) this.scheduleCleanup(editor);
  }

  /**
   * Checks a returning editor once VS Code has restored its folds, and
   * makes them again if it didn't (a view reopened in another group).
   */
  private awaitRestore(editor: vscode.TextEditor): void {
    this.restoring = true;
    clearTimeout(this.restoreTimer);
    this.restoreTimer = setTimeout(() => {
      void this.enqueue(async () => {
        if (editor !== this.editor || !this.restoring) return;
        this.restoring = false;
        const { reloaded } = this;
        this.reloaded = false;
        if (this.dirty || this.matches(editor)) return;
        if (editor !== vscode.window.activeTextEditor) {
          this.dirty = true;
          return;
        }
        const gaps = [...this.folded.values()];
        // Part of them may be back after a reload: drop those first.
        if (reloaded) this.dirty = true;
        this.folded.clear();
        this.stale.clear();
        this.open.clear();
        await this.sync(editor, gaps);
      });
    }, RESTORE_WAIT_MS);
  }

  /** Whether no gap on screen contradicts the folds this view expects. */
  private matches(editor: vscode.TextEditor): boolean {
    const onScreen = editor.visibleRanges.map((r) => ({ start: r.start.line, end: r.end.line }));
    const lastLine = editor.document.lineCount - 1;
    return [...this.folded].every(
      ([k, g]) => gapFolded(g, onScreen, lastLine) !== this.open.has(k),
    );
  }

  /**
   * Updates which gaps are open from the lines on screen (the user can fold
   * and unfold by hand); returns whether that changed.
   */
  observe(editor: vscode.TextEditor): boolean {
    // Before a restore lands, missing folds aren't the user's doing.
    if (editor !== this.editor || this.dirty || this.restoring) return false;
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

  /** Folds every gap again, the ones the user opened too (after a sync made them). */
  async foldAll(editor: vscode.TextEditor): Promise<void> {
    if (editor !== this.editor || this.dirty || this.folded.size === 0) return;
    const gaps = [...this.folded.values()];
    // A cursor a fold would hide is moved to the end of the gap's first line,
    // scrolling sideways when that line is long: put it at the line's start.
    const parked = editor.selections.map((s) => {
      const g = gaps.find((g) => s.active.line > g.line && s.active.line <= g.end);
      return g ? atLine(g.line) : s;
    });
    if (parked.some((s, i) => s !== editor.selections[i])) editor.selections = parked;
    await vscode.commands.executeCommand('editor.fold', {
      levels: 1,
      selectionLines: gaps.map((g) => g.line),
    });
    this.open.clear();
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
        // A range starting on a current gap's line would take that gap's fold
        // with it. One inside a gap is removed by putting the cursor on a line
        // the fold hides, and the editor moves it to the end of the gap's first
        // line, scrolling sideways; it waits until that gap goes away.
        const gaps = [...this.folded.values()];
        const removable = [...this.stale].filter(
          ([, s]) => !gaps.some((g) => g.line <= s.line && s.line <= g.end),
        );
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
    clearTimeout(this.restoreTimer);
  }
}

function key(gap: FoldGap): string {
  return `${gap.line}:${gap.end}`;
}

function atLine(line: number): vscode.Selection {
  return new vscode.Selection(line, 0, line, 0);
}

/**
 * Fold commands act on the selections: run one on temporary selections, then
 * restore the user's. Making or removing folds also scrolls to a selection, so
 * this scrolls back (`revealLine` leaves sideways scrolling alone).
 */
async function withSelections(
  editor: vscode.TextEditor,
  selections: vscode.Selection[],
  command: string,
  args?: object,
): Promise<void> {
  const saved = editor.selections;
  const anchor = scrollAnchor(editor);
  editor.selections = selections;
  try {
    await vscode.commands.executeCommand(command, args);
  } finally {
    editor.selections = saved;
    await scrollTo(editor, anchor);
  }
}

/**
 * The line to reveal at the top to get back to what is on screen now: not the
 * first one, as the editor leaves room above it for its sticky lines.
 */
export function scrollAnchor(editor: vscode.TextEditor): number | undefined {
  const config = vscode.workspace.getConfiguration('editor', editor.document);
  let above = Math.max(
    config.get('cursorSurroundingLines', 0),
    config.get('stickyScroll.enabled', true) ? config.get('stickyScroll.maxLineCount', 5) : 0,
  );
  for (const { start, end } of editor.visibleRanges) {
    const lines = end.line - start.line + 1;
    if (above < lines) return start.line + above;
    above -= lines;
  }
  return editor.visibleRanges[0]?.start.line;
}

/** Scrolls the active editor back to a `scrollAnchor`. */
export async function scrollTo(
  editor: vscode.TextEditor,
  anchor: number | undefined,
): Promise<void> {
  if (anchor !== undefined && editor === vscode.window.activeTextEditor)
    await vscode.commands.executeCommand('revealLine', { lineNumber: anchor, at: 'top' });
}
