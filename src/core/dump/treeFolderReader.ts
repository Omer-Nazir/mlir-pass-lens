import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runInTurns } from '../steps';
import { fingerprintRanges } from './fingerprint';
import { isHeaderLine } from './header';
import { parseTreeFileName, type TreeFileInfo } from './treeFolder';

/** Enough to cover the header and a block of alias definitions before the first op. */
const PROBE_BYTES = 64 * 1024;

/**
 * Finds the tree root for a folder the user picked: the `ir/` folder itself
 * or its parent. A tree root holds op folders that directly contain
 * numbered `.mlir` files. Returns undefined when neither level matches.
 */
export async function findTreeRoot(picked: string): Promise<string | undefined> {
  if (await isTreeRoot(picked)) return picked;
  for (const child of await subfolders(picked)) {
    if (await isTreeRoot(child)) return child;
  }
  return undefined;
}

async function isTreeRoot(dir: string): Promise<boolean> {
  for (const child of await subfolders(dir)) {
    const entries = await readdir(child, { withFileTypes: true }).catch(() => []);
    if (entries.some((e) => e.isFile() && parseTreeFileName(e.name))) return true;
  }
  return false;
}

async function subfolders(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => join(dir, e.name))
    .sort();
}

/** Files read at once; tree folders can hold thousands of small files. */
const READ_CONCURRENCY = 32;

/** Reads every `.mlir` file under the root once, collecting what ordering, scoping and unchanged detection need. */
export async function readTreeFiles(root: string, signal?: AbortSignal): Promise<TreeFileInfo[]> {
  const paths: { path: string; relPath: string }[] = [];
  async function walk(dir: string, rel: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    await Promise.all(
      entries.map(async (e) => {
        const relPath = rel ? `${rel}/${e.name}` : e.name;
        const path = join(dir, e.name);
        if (e.isDirectory()) await walk(path, relPath);
        else if (e.isFile() && e.name.endsWith('.mlir')) paths.push({ path, relPath });
      }),
    );
  }
  await walk(root, '');

  const files: TreeFileInfo[] = new Array<TreeFileInfo>(paths.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < paths.length) {
      const i = next++;
      files[i] = await readTreeFile(paths[i]!.path, paths[i]!.relPath, signal);
    }
  };
  await Promise.all(Array.from({ length: READ_CONCURRENCY }, worker));
  return files;
}

async function readTreeFile(
  path: string,
  relPath: string,
  signal: AbortSignal | undefined,
): Promise<TreeFileInfo> {
  const [info, bytes] = await Promise.all([stat(path), readFile(path, { signal })]);
  const firstNewline = bytes.indexOf(0x0a);
  const firstLine = bytes
    .subarray(0, firstNewline < 0 ? bytes.length : firstNewline)
    .toString('utf8')
    .replace(/\r$/, '');
  const hasHeaderLine = isHeaderLine(firstLine);
  const bodyStart = hasHeaderLine ? (firstNewline < 0 ? bytes.length : firstNewline + 1) : 0;
  return {
    relPath,
    mtimeMs: info.mtimeMs,
    firstLine,
    firstOpLine: findFirstOpLine(bytes, bodyStart),
    bodyStart,
    fingerprint: await runInTurns(
      fingerprintRanges(bytes, [{ start: bodyStart, end: bytes.length, firstLine: 0 }]),
      signal,
    ),
  };
}

/** The first column-0 op line, skipping aliases; only the top of the file is searched. */
function findFirstOpLine(bytes: Buffer, from: number): string | undefined {
  const lines = bytes
    .subarray(from, from + PROBE_BYTES)
    .toString('utf8')
    .split(/\r?\n/);
  // A line cut off by the probe size would give a truncated op name.
  if (from + PROBE_BYTES < bytes.length) lines.pop();
  return lines.find((l) => /^[A-Za-z_"%]/.test(l));
}
