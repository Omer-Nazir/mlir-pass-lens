import * as vscode from 'vscode';
import type { Dump } from '../../core/dump/dump';
import { scopeLabel } from '../../core/dump/header';
import { findDiffBaseline } from '../../core/passes/diffBaseline';
import type { PassEntry } from '../../core/passes/passEntries';
import { dumpLabel, dumpText, dumpUri, type DumpView, entryTitle } from '../dumpDocuments';
import { errorText, type Session } from '../session';

interface DiffSide {
  dump: Dump;
  view: DumpView;
  label: string;
}

/** Opens VS Code's diff editor, earlier dump on the left (SPEC §4). */
async function openDiff(
  session: Session,
  left: DiffSide,
  right: DiffSide,
  scopeText: string,
): Promise<void> {
  const suffix = scopeText ? ` (${scopeText})` : '';
  await vscode.commands.executeCommand(
    'vscode.diff',
    dumpUri(session, left.dump, { ...left.view, diff: true }),
    dumpUri(session, right.dump, { ...right.view, diff: true }),
    `${left.label} ↔ ${right.label}${suffix}`,
    { preview: true },
  );
}

export async function diffWithPrevious(session: Session, entry: PassEntry): Promise<void> {
  const baseline = findDiffBaseline(entry, session.source?.dumps ?? []);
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
      text = await dumpText(session, baseline.dump, view);
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read dump: ${errorText(error)}`);
      return;
    }
    if (text === undefined) {
      void vscode.window.showInformationMessage(
        `No earlier dump of ${scope} to compare with: ${dumpLabel(session, baseline.dump)} doesn't contain it.`,
      );
      return;
    }
  }
  const left: DiffSide = { dump: baseline.dump, view, label: dumpLabel(session, baseline.dump) };
  await openDiff(session, left, entrySide(entry), scope);
}

export async function diffBeforeAfter(session: Session, entry: PassEntry): Promise<void> {
  if (!entry.before || !entry.after) {
    void vscode.window.showInformationMessage(
      `${entryTitle(entry)} has no Before and After pair to compare.`,
    );
    return;
  }
  const title = entryTitle(entry);
  await openDiff(
    session,
    { dump: entry.before, view: {}, label: `${title} Before` },
    { dump: entry.after, view: {}, label: 'After' },
    scopeLabel(entry.after.header.scope),
  );
}

function entrySide(entry: PassEntry): DiffSide {
  return { dump: entry.after ?? entry.primary, view: {}, label: entryTitle(entry) };
}

/** The scope for a diff title: shown when both sides share it. */
function sharedScope(a: PassEntry, b: PassEntry): string {
  const left = scopeLabel(a.primary.header.scope);
  return left === scopeLabel(b.primary.header.scope) ? left : '';
}

/** Compares two entries; the earlier one is always on the left (SPEC §4). */
export async function compareEntries(session: Session, a: PassEntry, b: PassEntry): Promise<void> {
  const [left, right] = a.primary.index <= b.primary.index ? [a, b] : [b, a];
  await openDiff(session, entrySide(left), entrySide(right), sharedScope(left, right));
}
