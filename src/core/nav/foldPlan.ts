/** A fold: its first line stays on screen, the lines after it up to `end` are hidden. */
interface Fold {
  line: number;
  end: number;
}

interface FoldPlan<F extends Fold> {
  /** Folds to create, while the old ones still hide their lines. */
  create: F[];
  /** Old folds left over after the creates: unfold them by their first line. */
  unfold: F[];
  /** Unfolded folds still in the editor, to remove when it is idle. */
  stale: F[];
}

/**
 * How to go from the folds the editor has to `wanted`. Creating first
 * means the text never shows unfolded on the way. A created fold replaces
 * one starting on the same line and drops one it crosses, so those are
 * gone; one it nests inside stays and is unfolded after.
 */
export function planFolds<F extends Fold>(
  folded: readonly F[],
  stale: readonly F[],
  wanted: readonly F[],
): FoldPlan<F> {
  const key = (f: Fold) => `${f.line}:${f.end}`;
  const have = new Set(folded.map(key));
  const keep = new Set(wanted.map(key));
  const create = wanted.filter((f) => !have.has(key(f)));
  const survives = (f: Fold) =>
    !create.some((c) => c.line === f.line || crosses(c, f) || crosses(f, c));
  return {
    create,
    unfold: folded.filter((f) => !keep.has(key(f)) && survives(f)),
    stale: stale.filter((f) => !keep.has(key(f)) && survives(f)),
  };
}

/** `b` starts inside `a` and ends after it. */
function crosses(a: Fold, b: Fold): boolean {
  return a.line < b.line && b.line <= a.end && b.end > a.end;
}
