import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Dump, INPUT_HEADER, scopePathKey } from './dump';
import { fingerprintRanges, fingerprintText } from './fingerprint';
import { indexSingleFile } from './singleFile';
import type { TextRange } from './textRange';
import { buildTreeDumps } from './treeFolder';
import { findTreeRoot, readTreeFiles } from './treeFolderReader';

export interface LoadedSource {
  kind: 'file' | 'folder';
  /** The dump file, or the tree root folder. */
  path: string;
  dumps: Dump[];
  /** Log text ranges (single files only). */
  log: TextRange[];
  /** Different scopes interleave (single files only). */
  interleaved: boolean;
}

export async function loadDumpFile(path: string): Promise<LoadedSource> {
  const bytes = await readFile(path);
  const index = indexSingleFile(bytes);
  const dumps: Dump[] = index.dumps.map((raw, i) => {
    const header = raw.header ?? INPUT_HEADER;
    const scopePath = header.scope ? [header.scope] : [];
    return {
      index: i,
      header,
      isInput: raw.header === undefined,
      scopePath,
      scopeKey: scopePathKey(scopePath),
      numberPath: undefined,
      isContainer: false,
      fingerprint: fingerprintRanges(bytes, raw.body),
      source: { kind: 'range', headerLine: raw.headerLine, body: raw.body },
    };
  });
  return { kind: 'file', path, dumps, log: index.log, interleaved: index.interleaved };
}

/** Loads a tree folder; undefined when the picked folder holds no tree. */
export async function loadDumpFolder(picked: string): Promise<LoadedSource | undefined> {
  const root = await findTreeRoot(picked);
  if (root === undefined) return undefined;
  const treeDumps = buildTreeDumps(await readTreeFiles(root));
  const dumps: Dump[] = [];
  for (const [i, t] of treeDumps.entries()) {
    const text = await readFile(join(root, t.relPath), 'utf8');
    dumps.push({
      index: i,
      header: t.header,
      isInput: false,
      scopePath: t.scopePath,
      scopeKey: scopePathKey(t.scopePath),
      numberPath: t.numberPath,
      isContainer: t.isContainer,
      fingerprint: fingerprintText(t.hasHeaderLine ? dropFirstLine(text) : text),
      source: { kind: 'file', relPath: t.relPath, hasHeaderLine: t.hasHeaderLine },
    });
  }
  return { kind: 'folder', path: root, dumps, log: [], interleaved: false };
}

/** Reads one dump's IR text, without its header line. */
export async function readDumpText(source: LoadedSource, dump: Dump): Promise<string> {
  if (dump.source.kind === 'file') {
    const text = await readFile(join(source.path, dump.source.relPath), 'utf8');
    return dump.source.hasHeaderLine ? dropFirstLine(text) : text;
  }
  return readRanges(source.path, dump.source.body);
}

export async function readLogText(source: LoadedSource): Promise<string> {
  return source.log.length === 0 ? '' : readRanges(source.path, source.log);
}

/** Absolute path of the file holding a dump. */
export function dumpFilePath(source: LoadedSource, dump: Dump): string {
  return dump.source.kind === 'file' ? join(source.path, dump.source.relPath) : source.path;
}

async function readRanges(path: string, ranges: readonly TextRange[]): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const parts: Uint8Array[] = [];
    for (const r of ranges) {
      const buffer = Buffer.alloc(r.end - r.start);
      await handle.read(buffer, 0, buffer.length, r.start);
      parts.push(buffer);
    }
    // Ranges hold whole lines, so no multi-byte character is split.
    return Buffer.concat(parts).toString('utf8');
  } finally {
    await handle.close();
  }
}

function dropFirstLine(text: string): string {
  const nl = text.indexOf('\n');
  return nl < 0 ? '' : text.slice(nl + 1);
}
