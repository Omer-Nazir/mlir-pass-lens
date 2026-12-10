import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { readDumpText, readLogText } from '../core/dump/loadSource';
import type { PassEntry } from '../core/passes/passEntries';
import { errorText, type Session } from './session';

export const DUMP_SCHEME = 'mlir-pass-lens-dump';

/** Read-only documents for dump text: `/<generation>/<dump index>/<title>.mlir`. */
export class DumpDocumentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly session: Session) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const [generation, index] = uri.path.split('/').slice(1);
    const source = this.session.source;
    if (!source || Number(generation) !== this.session.generation) {
      return '// This dump belongs to a source that is no longer loaded.\n';
    }
    try {
      if (index === 'log') return await readLogText(source);
      const dump = this.session.dumpAt(Number(generation), Number(index));
      return dump ? await readDumpText(source, dump) : '';
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read dump: ${errorText(error)}`);
      return '';
    }
  }
}

export function entryTitle(entry: PassEntry): string {
  return `#${entry.order} ${entry.primary.header.passArg}`;
}

export function dumpUri(session: Session, dump: Dump): vscode.Uri {
  const entry = session.entryOf(dump);
  const title = entry ? `${entryTitle(entry)} (${dump.header.when})` : dump.header.passArg;
  return vscode.Uri.from({
    scheme: DUMP_SCHEME,
    path: `/${session.generation}/${dump.index}/${sanitize(title)}.mlir`,
  });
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
