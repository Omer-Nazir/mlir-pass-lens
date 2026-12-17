import { basename, dirname } from 'node:path';
import * as vscode from 'vscode';
import { type Dump, scopesBelowTop } from '../core/dump/dump';
import { extractOp } from '../core/dump/extractOp';
import { type Scope, scopeLabel } from '../core/dump/header';
import { readDumpText, readLogText } from '../core/dump/loadSource';
import { hasLocations, stripLocationsFromText } from '../core/dump/locations';
import { isRecord } from '../core/typeGuards';
import type { StripLocations } from './compare/stripLocations';
import type { PassEntry } from '../core/passes/passEntries';
import { ReadOnlyFiles } from './readOnlyFiles';
import { errorText, type OpenSource, type Session } from './session';

export const DUMP_SCHEME = 'mlir-pass-lens-dump';

/** How a dump is shown; encoded in the URI query so each variant is its own document. */
export interface DumpView {
  /** Show only this op, extracted from the dump of an enclosing scope. */
  extract?: Scope[];
  /** A side of a diff opened by the extension: locations follow the Strip Locations toggle. */
  diff?: true;
}

/**
 * Read-only documents for dump text. The path reads as a title in tabs and
 * breadcrumbs, `/<folder>/<dump file>/<scope>/…/<pass> (After).mlir`: VS Code
 * tells tabs with the same name apart by the folders above it. Which dump it is
 * (load generation and index) and the DumpView live as JSON in the query. Diff
 * sides follow the Strip Locations toggle.
 */
export class DumpDocumentProvider extends ReadOnlyFiles {
  private readonly stripListener: vscode.Disposable;

  constructor(
    private readonly session: Session,
    private readonly strip: StripLocations,
  ) {
    super(DUMP_SCHEME);
    // Re-render every open diff side, so the toggle applies at once.
    this.stripListener = strip.onDidChange(() => {
      for (const doc of vscode.workspace.textDocuments) {
        if (doc.uri.scheme === DUMP_SCHEME && viewOfUri(doc.uri).diff) this.fileChanged(doc.uri);
      }
    });
  }

  override dispose(): void {
    this.stripListener.dispose();
    super.dispose();
  }

  protected async textOf(uri: vscode.Uri): Promise<string> {
    const address = addressOfUri(uri);
    const open = await restoredSource(this.session, uri);
    if (!address || !open) {
      return '// This dump belongs to a source that is no longer loaded.\n';
    }
    try {
      if (address.index === 'log') return await readLogText(open.source);
      const dump = open.source.dumps[address.index];
      if (!dump) return '';
      const view = viewOfUri(uri);
      const text = await dumpText(open, dump, view);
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

/** The pass's command-line name, `canonicalize`; its class name when the header has none. */
export function entryTitle(entry: PassEntry): string {
  return passTitle(entry.primary);
}

export function dumpLabel(dump: Dump): string {
  return passTitle(dump);
}

function passTitle(dump: Dump): string {
  return dump.header.passArg || dump.header.passName;
}

export function dumpUri(open: OpenSource, dump: Dump, view: DumpView = {}): vscode.Uri {
  const folders = scopesBelowTop(dump.scopePath).map((s) => sanitize(scopeLabel(s)));
  const file = `${sanitize(passTitle(dump))} (${dump.header.when}).mlir`;
  return vscode.Uri.from({
    scheme: DUMP_SCHEME,
    path: documentPath(open, [...folders, file]),
    query: JSON.stringify({ g: open.generation, i: dump.index, ...view }),
  });
}

/** Below the last two names of the source's path: a tree folder is usually called `ir`. */
function documentPath({ source }: OpenSource, names: readonly string[]): string {
  const folders = [basename(dirname(source.path)), basename(source.path)].filter(Boolean);
  return `/${[...folders.map(sanitize), ...names].join('/')}`;
}

/** Which dump of which load a URI names. */
function addressOfUri(uri: vscode.Uri): { generation: number; index: number | 'log' } | undefined {
  const query = parseQuery(uri);
  const generation = query?.['g'];
  const index = query?.['i'];
  if (typeof generation !== 'number') return undefined;
  if (typeof index === 'number' || index === 'log') return { generation, index };
  return undefined;
}

function parseQuery(uri: vscode.Uri): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = uri.query ? JSON.parse(uri.query) : undefined;
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    // A hand-edited or foreign query names no dump.
    return undefined;
  }
}

/** The text a DumpView shows, before any location stripping; undefined when the op to extract isn't there. */
export async function dumpText(
  { source }: OpenSource,
  dump: Dump,
  view: DumpView,
): Promise<string | undefined> {
  const text = await readDumpText(source, dump);
  return view.extract ? extractOp(text, view.extract) : text;
}

function viewOfUri(uri: vscode.Uri): DumpView {
  const parsed = parseQuery(uri);
  if (!parsed) return {};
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

export function logUri(open: OpenSource): vscode.Uri {
  return vscode.Uri.from({
    scheme: DUMP_SCHEME,
    path: documentPath(open, ['Log.log']),
    query: JSON.stringify({ g: open.generation, i: 'log' }),
  });
}

/** A dump and the open source it belongs to. */
export interface OpenedDump {
  open: OpenSource;
  dump: Dump;
}

/** Parses a dump URI back to its dump, if it belongs to an open source. */
export function dumpOfUri(session: Session, uri: vscode.Uri): OpenedDump | undefined {
  if (uri.scheme !== DUMP_SCHEME) return undefined;
  const address = addressOfUri(uri);
  const open = session.sources.find((s) => s.generation === address?.generation);
  if (!open || !address || address.index === 'log') return undefined;
  const dump = open.source.dumps[address.index];
  return dump && { open, dump };
}

/**
 * The open source a dump URI names. Tabs kept over a window reload ask before
 * their source is loaded again, so this waits for it.
 */
export async function restoredSource(
  session: Session,
  uri: vscode.Uri,
): Promise<OpenSource | undefined> {
  const address = addressOfUri(uri);
  if (!address) return undefined;
  await session.restored(address.generation);
  return session.sources.find((s) => s.generation === address.generation);
}

/** Whether a dump URI is of this source, or of an earlier load of it. */
export function isFromSource({ generation, earlier }: OpenSource, uri: vscode.Uri): boolean {
  const address = addressOfUri(uri);
  return address !== undefined && [generation, ...earlier].includes(address.generation);
}

/** The dump and view a dump document shows, if it belongs to an open source. */
export function shownDump(
  session: Session,
  uri: vscode.Uri,
): (OpenedDump & { view: DumpView }) | undefined {
  const found = dumpOfUri(session, uri);
  // A side of a diff saves like the plain dump; stripping is a display toggle.
  const { extract } = viewOfUri(uri);
  return found && { ...found, view: extract ? { extract } : {} };
}

export async function openDump(session: Session, dump: Dump): Promise<void> {
  const open = session.sourceOf(dump);
  if (!open) return;
  const doc = await vscode.workspace.openTextDocument(dumpUri(open, dump));
  await vscode.window.showTextDocument(doc, { preview: true });
}

function sanitize(title: string): string {
  return title.replace(/[/\\]/g, '_');
}
