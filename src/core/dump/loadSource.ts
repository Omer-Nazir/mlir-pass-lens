import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runInTurns, type Steps } from '../steps';
import { type Dump, INPUT_HEADER, scopePathKey } from './dump';
import { isTopLevelModuleScope } from './header';
import { fingerprintRanges } from './fingerprint';
import { holdsNestedOp, printedOp } from './printedOps';
import { inferScopePaths } from './scopeInference';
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
  /** Size of the dump file in bytes (single files only). */
  byteSize: number | undefined;
}

/** Loads a dump file; rejects once `signal` is aborted. */
export async function loadDumpFile(path: string, signal?: AbortSignal): Promise<LoadedSource> {
  const bytes = await readFile(path, { signal });
  return { kind: 'file', path, ...(await runInTurns(splitFile(bytes), signal)) };
}

/** Splitting a large file takes seconds, so it is done in steps. */
function* splitFile(bytes: Buffer): Steps<Omit<LoadedSource, 'kind' | 'path'>> {
  const index = yield* indexSingleFile(bytes);
  const dumps: Dump[] = [];
  for (const [i, raw] of index.dumps.entries()) {
    const header = raw.header ?? INPUT_HEADER;
    const scopePath = header.scope ? [header.scope] : [];
    dumps.push({
      index: i,
      header,
      isInput: raw.header === undefined,
      scopePath,
      scopeKey: scopePathKey(scopePath),
      numberPath: undefined,
      isContainer: false,
      fingerprint: yield* fingerprintRanges(bytes, raw.body),
      source: { kind: 'range', headerLine: raw.headerLine, body: raw.body },
    });
    yield;
  }
  if (dumps.some((d) => d.header.scope)) shareTopLevelScope(dumps);
  else
    inferScopes(
      bytes,
      dumps,
      index.dumps.map((raw) => raw.body),
    );
  return {
    dumps,
    log: index.log,
    interleaved: index.interleaved,
    byteSize: bytes.length,
  };
}

/**
 * The input IR has no header. When passes on the top-level module print
 * `('builtin.module' operation)`, give the input that scope too, so it is the
 * previous dump of the first module pass and sits in the same scope group.
 */
function shareTopLevelScope(dumps: Dump[]): void {
  const input = dumps[0];
  const scope = dumps.find((d) => !d.isInput)?.header.scope;
  if (!input?.isInput || !scope || !isTopLevelModuleScope(scope)) return;
  input.scopePath = [scope];
  input.scopeKey = scopePathKey(input.scopePath);
}

/**
 * Headers name no scope when the run didn't print module scope; each dump
 * then prints the op its pass ran on, from which the scopes are rebuilt.
 */
function inferScopes(bytes: Uint8Array, dumps: Dump[], bodies: readonly TextRange[][]): void {
  const holds = new Map<string, boolean>();
  const paths = inferScopePaths({
    targets: bodies.map((body) => printedOp(bytes, body)),
    contains(index, scope) {
      const key = `${index}\u0000${scope.opName}\u0000${scope.symbol ?? ''}`;
      let result = holds.get(key);
      if (result === undefined) {
        result = holdsNestedOp(bytes, bodies[index] ?? [], scope);
        holds.set(key, result);
      }
      return result;
    },
  });
  dumps.forEach((dump, i) => {
    const path = paths[i] ?? [];
    dump.scopePath = path;
    dump.scopeKey = scopePathKey(path);
    // The input's header is shared; it stays scope-less like the input itself.
    if (!dump.isInput) dump.header.scope = path[path.length - 1];
  });
}

/** Loads a tree folder; undefined when the picked folder holds no tree. Rejects once `signal` is aborted. */
export async function loadDumpFolder(
  picked: string,
  signal?: AbortSignal,
): Promise<LoadedSource | undefined> {
  const root = await findTreeRoot(picked);
  if (root === undefined) return undefined;
  const dumps: Dump[] = buildTreeDumps(await readTreeFiles(root, signal)).map((t, i) => ({
    index: i,
    header: t.header,
    isInput: false,
    scopePath: t.scopePath,
    scopeKey: scopePathKey(t.scopePath),
    numberPath: t.numberPath,
    isContainer: t.isContainer,
    fingerprint: t.fingerprint,
    source: { kind: 'file', relPath: t.relPath, bodyStart: t.bodyStart },
  }));
  return { kind: 'folder', path: root, dumps, log: [], interleaved: false, byteSize: undefined };
}

/** Reads one dump's IR text, without its header line. */
export async function readDumpText(source: LoadedSource, dump: Dump): Promise<string> {
  if (dump.source.kind === 'file') {
    const bytes = await readFile(join(source.path, dump.source.relPath));
    return bytes.subarray(dump.source.bodyStart).toString('utf8');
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
  const total = ranges.reduce((n, r) => n + r.end - r.start, 0);
  const buffer = Buffer.allocUnsafe(total);
  const handle = await open(path, 'r');
  try {
    let offset = 0;
    for (const r of ranges) {
      await handle.read(buffer, offset, r.end - r.start, r.start);
      offset += r.end - r.start;
    }
  } finally {
    await handle.close();
  }
  // Ranges hold whole lines, so no multi-byte character is split.
  return buffer.toString('utf8');
}
