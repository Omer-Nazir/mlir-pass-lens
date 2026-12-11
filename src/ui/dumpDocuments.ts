import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { extractOp } from '../core/dump/extractOp';
import type { Scope } from '../core/dump/header';
import { readDumpText, readLogText } from '../core/dump/loadSource';
import { hasLocations, stripLocationsFromText } from '../core/dump/locations';
import { isRecord } from '../core/typeGuards';
import type { StripLocations } from './compare/stripLocations';
import type { PassEntry } from '../core/passes/passEntries';
import { errorText, type Session } from './session';

export const DUMP_SCHEME = 'mlir-pass-lens-dump';

/** How a dump is shown; encoded in the URI query so each variant is its own document. */
export interface DumpView {
  /** Show only this op, extracted from the dump of an enclosing scope. */
  extract?: Scope[];
  /** A side of a diff opened by the extension: locations follow the Strip Locations toggle. */
  diff?: true;
}

/**
 * Read-only documents for dump text: `/<generation>/<dump index>/<title>.mlir`,
 * with the DumpView as JSON in the query. Diff sides follow the Strip
 * Locations toggle.
 */
export class DumpDocumentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly stripListener: vscode.Disposable;

  constructor(
    private readonly session: Session,
    private readonly strip: StripLocations,
  ) {
    // Re-render every open diff side, so the toggle applies at once.
    this.stripListener = strip.onDidChange(() => {
      for (const doc of vscode.workspace.textDocuments) {
        if (doc.uri.scheme === DUMP_SCHEME && viewOfUri(doc.uri).diff) this.changed.fire(doc.uri);
      }
    });
  }

  dispose(): void {
    this.stripListener.dispose();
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
      const view = viewOfUri(uri);
      const text = await dumpText(this.session, dump, view);
      if (text === undefined) return '// The operation was not found in this dump.\n';
      if (!view.diff) return text;
      this.strip.note(uri, hasLocations(text));
      return this.strip.enabled ? stripLocationsFromText(text) : text;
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

/** The text a DumpView shows, before any location stripping; undefined when the op to extract isn't there. */
export async function dumpText(
  session: Session,
  dump: Dump,
  view: DumpView,
): Promise<string | undefined> {
  const source = session.source;
  if (!source) throw new Error('no dump source is loaded');
  const text = await readDumpText(source, dump);
  return view.extract ? extractOp(text, view.extract) : text;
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

export function logUri(session: Session): vscode.Uri {
  return vscode.Uri.from({ scheme: DUMP_SCHEME, path: `/${session.generation}/log/Log.log` });
}

/** Parses a dump URI back to its dump, if it belongs to the loaded source. */
export function dumpOfUri(session: Session, uri: vscode.Uri): Dump | undefined {
  if (uri.scheme !== DUMP_SCHEME) return undefined;
  const [generation, index] = uri.path.split('/').slice(1);
  return session.dumpAt(Number(generation), Number(index));
}

/** The dump and view a dump document shows, if it belongs to the loaded source. */
export function shownDump(
  session: Session,
  uri: vscode.Uri,
): { dump: Dump; view: DumpView } | undefined {
  const dump = dumpOfUri(session, uri);
  // A side of a diff saves like the plain dump; stripping is a display toggle.
  const { extract } = viewOfUri(uri);
  return dump && { dump, view: extract ? { extract } : {} };
}

export async function openDump(session: Session, dump: Dump): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(dumpUri(session, dump));
  await vscode.window.showTextDocument(doc, { preview: true });
}

function sanitize(title: string): string {
  return title.replace(/[/\\]/g, '_');
}
