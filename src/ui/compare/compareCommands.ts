import * as vscode from 'vscode';
import type { Dump } from '../../core/dump/dump';
import { scopeLabel } from '../../core/dump/header';
import { findDiffBaseline } from '../../core/passes/diffBaseline';
import type { PassEntry } from '../../core/passes/passEntries';
import { dumpLabel, dumpText, dumpUri, type DumpView, entryTitle } from '../dumpDocuments';
import { errorText, type OpenSource, type Session } from '../session';
import { sourceName } from '../sourceName';

interface DiffSide {
  open: OpenSource;
  dump: Dump;
  view: DumpView;
  label: string;
}

/** Opens VS Code's diff editor, earlier dump on the left. */
async function openDiff(left: DiffSide, right: DiffSide, scopeText: string): Promise<void> {
  const suffix = scopeText ? ` (${scopeText})` : '';
  await vscode.commands.executeCommand(
    'vscode.diff',
    dumpUri(left.open, left.dump, { ...left.view, diff: true }),
    dumpUri(right.open, right.dump, { ...right.view, diff: true }),
    `${left.label} ↔ ${right.label}${suffix}`,
    { preview: true },
  );
}

export async function diffWithPrevious(session: Session, entry: PassEntry): Promise<void> {
  const open = session.sourceOf(entry.primary);
  if (!open) return;
  const baseline = findDiffBaseline(entry, open.source.dumps);
  const scope = scopeLabel(entry.primary.header.scope);
  if (!baseline) {
    void vscode.window.showInformationMessage(
      `No earlier dump of ${scope || 'this scope'} to compare with.`,
    );
    return;
  }
  const view: DumpView = baseline.kind === 'extract' ? { extract: baseline.path } : {};
  // Check the op is really there before opening a diff against it.
  if (baseline.kind === 'extract') {
    let text: string | undefined;
    try {
      text = await dumpText(open, baseline.dump, view);
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read dump: ${errorText(error)}`);
      return;
    }
    if (text === undefined) {
      void vscode.window.showInformationMessage(
        `No earlier dump of ${scope} to compare with: ${dumpLabel(baseline.dump)} doesn't contain it.`,
      );
      return;
    }
  }
  const left: DiffSide = { open, dump: baseline.dump, view, label: dumpLabel(baseline.dump) };
  await openDiff(left, entrySide(open, entry), scope);
}

export async function diffBeforeAfter(session: Session, entry: PassEntry): Promise<void> {
  if (!entry.before || !entry.after) {
    void vscode.window.showInformationMessage(
      `${entryTitle(entry)} has no Before and After pair to compare.`,
    );
    return;
  }
  const open = session.sourceOf(entry.primary);
  if (!open) return;
  await openDiff(
    { open, dump: entry.before, view: {}, label: `${entryTitle(entry)} Before` },
    { open, dump: entry.after, view: {}, label: 'After' },
    scopeLabel(entry.after.header.scope),
  );
}

function entrySide(open: OpenSource, entry: PassEntry): DiffSide {
  return { open, dump: entry.after ?? entry.primary, view: {}, label: entryTitle(entry) };
}

/** The scope for a diff title: shown when both sides share it. */
function sharedScope(a: PassEntry, b: PassEntry): string {
  const left = scopeLabel(a.primary.header.scope);
  return left === scopeLabel(b.primary.header.scope) ? left : '';
}

/**
 * Compares two entries; the one listed first is always on the left. The title
 * names the dump files or folders when they are from different ones.
 */
export async function compareEntries(session: Session, a: PassEntry, b: PassEntry): Promise<void> {
  const openA = session.sourceOf(a.primary);
  const openB = session.sourceOf(b.primary);
  if (!openA || !openB) return;
  const sides = [
    { open: openA, entry: a },
    { open: openB, entry: b },
  ].sort((x, y) => x.open.order - y.open.order || x.entry.primary.index - y.entry.primary.index);
  const [left, right] = sides.map(({ open, entry }) => {
    const side = entrySide(open, entry);
    return openA === openB
      ? side
      : { ...side, label: `${sourceName(session, open)}: ${side.label}` };
  });
  await openDiff(left!, right!, sharedScope(a, b));
}
