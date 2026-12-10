import * as vscode from 'vscode';
import type { Dump } from '../../core/dump/dump';
import { scopeLabel } from '../../core/dump/header';
import { hasLocations } from '../../core/dump/locations';
import { findDiffBaseline } from '../../core/passes/diffBaseline';
import { diffLocations } from './diffLocations';
import type { PassEntry } from '../../core/passes/passEntries';
import { dumpLabel, dumpText, dumpUri, type DumpView, entryTitle } from '../dumpDocuments';
import { errorText, type Session } from '../session';

interface DiffSide {
  dump: Dump;
  view: DumpView;
  label: string;
}

/** Opens VS Code's diff editor, earlier dump on the left (SPEC §4). */
export async function openDiff(
  session: Session,
  left: DiffSide,
  right: DiffSide,
  scopeText: string,
): Promise<void> {
  const leftUri = dumpUri(session, left.dump, { ...left.view, diff: true });
  const rightUri = dumpUri(session, right.dump, { ...right.view, diff: true });
  try {
    const [leftText, rightText] = await Promise.all([
      dumpText(session, left.dump, left.view),
      dumpText(session, right.dump, right.view),
    ]);
    diffLocations.record(
      leftUri,
      rightUri,
      hasLocations(leftText ?? '') || hasLocations(rightText ?? ''),
    );
  } catch (error) {
    void vscode.window.showErrorMessage(`Could not read dump: ${errorText(error)}`);
    return;
  }
  const suffix = scopeText ? ` (${scopeText})` : '';
  await vscode.commands.executeCommand(
    'vscode.diff',
    leftUri,
    rightUri,
    `${left.label} ↔ ${right.label}${suffix}`,
    { preview: true },
  );
}

export async function diffWithPrevious(session: Session, entry: PassEntry): Promise<void> {
  const dumps = session.source?.dumps ?? [];
  const baseline = findDiffBaseline(entry, dumps);
  const scope = scopeLabel(entry.primary.header.scope);
  const right: DiffSide = {
    dump: entry.after ?? entry.primary,
    view: {},
    label: entryTitle(entry),
  };
  if (!baseline) {
    void vscode.window.showInformationMessage(
      `No earlier dump of ${scope || 'this scope'} to compare with.`,
    );
    return;
  }
  const view: DumpView = baseline.kind === 'extract' ? { extract: baseline.path } : {};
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
  await openDiff(session, left, right, scope);
}

export async function diffBeforeAfter(session: Session, entry: PassEntry): Promise<void> {
  if (!entry.before || !entry.after) return;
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

/** Compares two entries: `left` and `right` as given. */
export async function compareEntries(
  session: Session,
  left: PassEntry,
  right: PassEntry,
): Promise<void> {
  await openDiff(session, entrySide(left), entrySide(right), sharedScope(left, right));
}

/** Compares two entries with the earlier one on the left. */
export async function compareInOrder(session: Session, a: PassEntry, b: PassEntry): Promise<void> {
  const [left, right] = a.primary.index <= b.primary.index ? [a, b] : [b, a];
  await compareEntries(session, left, right);
}
