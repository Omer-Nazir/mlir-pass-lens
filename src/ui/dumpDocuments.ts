import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { extractOp } from '../core/dump/extractOp';
import type { Scope } from '../core/dump/header';
import { readDumpText, readLogText } from '../core/dump/loadSource';
import { stripLocationsFromText } from '../core/dump/locations';
import type { PassEntry } from '../core/passes/passEntries';
import { errorText, type Session } from './session';

export const DUMP_SCHEME = 'mlir-pass-lens-dump';

/** How a dump is shown; encoded in the URI query so each variant is its own document. */
export interface DumpView {
  /** Show only this op, extracted from the dump of an enclosing scope (SPEC §4). */
  extract?: Scope[];
  /** A side of a diff opened by the extension: locations follow the Strip Locations toggle. */
  diff?: true;
}

/**
 * Read-only documents for dump text: `/<generation>/<dump index>/<title>.mlir`,
 * with the DumpView as JSON in the query.
 */
export class DumpDocumentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('mlirPassLens.diff.stripLocations')) this.refreshDiffs();
  });

  constructor(private readonly session: Session) {}

  /** Re-renders every open diff side, so the strip toggle applies at once. */
  private refreshDiffs(): void {
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === DUMP_SCHEME && viewOfUri(doc.uri).diff) this.changed.fire(doc.uri);
    }
  }

  dispose(): void {
    this.configListener.dispose();
    this.changed.dispose();
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const source = this.session.source;
    const [generation, index] = uri.path.split('/').slice(1);
    if (!source || Number(generation) !== this.session.generation) {
      return '// This dump belongs to a source that is no longer loaded.\n';
    }
    try {
      if (index === 'log') return await readLogText(source);
      const dump = dumpOfUri(this.session, uri);
      if (!dump) return '';
      return (
        (await dumpText(this.session, dump, viewOfUri(uri))) ??
        '// The operation was not found in this dump.\n'
      );
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read dump: ${errorText(error)}`);
      return '';
    }
  }
}

export function entryTitle(entry: PassEntry): string {
  return `#${entry.order} ${entry.primary.header.passArg}`;
}

/** `#12 canonicalize`, or the pass argument for a dump outside any entry. */
export function dumpLabel(session: Session, dump: Dump): string {
  const entry = session.entryOf(dump);
  return entry ? entryTitle(entry) : dump.header.passArg;
}

export function dumpUri(session: Session, dump: Dump, view: DumpView = {}): vscode.Uri {
  const title = `${dumpLabel(session, dump)} (${dump.header.when})`;
  return vscode.Uri.from({
    scheme: DUMP_SCHEME,
    path: `/${session.generation}/${dump.index}/${sanitize(title)}.mlir`,
    query: Object.keys(view).length > 0 ? JSON.stringify(view) : '',
  });
}

/** The text a DumpView shows; undefined when the op to extract isn't there. */
export async function dumpText(
  session: Session,
  dump: Dump,
  view: DumpView,
): Promise<string | undefined> {
  const source = session.source;
  if (!source) return undefined;
  const text = await readDumpText(source, dump);
  const shown = view.extract ? extractOp(text, view.extract) : text;
  if (shown === undefined || !view.diff || !stripLocationsEnabled()) return shown;
  return stripLocationsFromText(shown);
}

export function stripLocationsEnabled(): boolean {
  return vscode.workspace
    .getConfiguration('mlirPassLens')
    .get<boolean>('diff.stripLocations', true);
}

function viewOfUri(uri: vscode.Uri): DumpView {
  let parsed: unknown;
  try {
    parsed = uri.query ? JSON.parse(uri.query) : {};
  } catch {
    // A hand-edited or foreign query: show the dump as is.
    return {};
  }
  if (!isRecord(parsed)) return {};
  const view: DumpView = {};
  const extract = parsed['extract'];
  if (Array.isArray(extract) && extract.every(isScope)) view.extract = extract;
  if (parsed['diff'] === true) view.diff = true;
  return view;
}

function isScope(value: unknown): value is Scope {
  return (
    isRecord(value) &&
    typeof value['opName'] === 'string' &&
    (value['symbol'] === undefined || typeof value['symbol'] === 'string')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function logUri(session: Session): vscode.Uri {
  return vscode.Uri.from({ scheme: DUMP_SCHEME, path: `/${session.generation}/log/Log.log` });
}

/** Parses a dump URI back to its dump, if it belongs to the loaded source. */
export function dumpOfUri(session: Session, uri: vscode.Uri): Dump | undefined {
  if (uri.scheme !== DUMP_SCHEME) return undefined;
  const [generation, index] = uri.path.split('/').slice(1);
  return session.dumpAt(Number(generation), Number(index));
}

export async function openDump(session: Session, dump: Dump): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(dumpUri(session, dump));
  await vscode.window.showTextDocument(doc, { preview: true });
}

function sanitize(title: string): string {
  return title.replace(/[/\\]/g, '_');
}
