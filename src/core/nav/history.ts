/** A state with the source line the change was about, to put the cursor back there. */
export interface HistoryEntry<T> {
  state: T;
  subjectLine: number | undefined;
}

/** Per-view undo/redo (SPEC §5.8): every change pushes the previous state. */
export class History<T> {
  private undoStack: HistoryEntry<T>[] = [];
  private redoStack: HistoryEntry<T>[] = [];

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Records `previous` before a change; a new change clears redo. */
  record(previous: T, subjectLine: number | undefined): void {
    this.undoStack.push({ state: previous, subjectLine });
    this.redoStack = [];
  }

  undo(current: T, currentLine: number | undefined): HistoryEntry<T> | undefined {
    const entry = this.undoStack.pop();
    if (entry)
      this.redoStack.push({ state: current, subjectLine: entry.subjectLine ?? currentLine });
    return entry;
  }

  redo(current: T, currentLine: number | undefined): HistoryEntry<T> | undefined {
    const entry = this.redoStack.pop();
    if (entry)
      this.undoStack.push({ state: current, subjectLine: entry.subjectLine ?? currentLine });
    return entry;
  }

  /** Rewrites every entry (after a rebuild); entries mapped to undefined are dropped. */
  map(f: (state: T) => T | undefined): void {
    const move = (stack: HistoryEntry<T>[]) =>
      stack.flatMap((e) => {
        const state = f(e.state);
        return state ? [{ state, subjectLine: e.subjectLine }] : [];
      });
    this.undoStack = move(this.undoStack);
    this.redoStack = move(this.redoStack);
  }
}
