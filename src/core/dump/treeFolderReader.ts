import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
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

/** Lists every `.mlir` file under the root with what ordering and scoping need. */
export async function readTreeFiles(root: string): Promise<TreeFileInfo[]> {
  const files: TreeFileInfo[] = [];
  async function walk(dir: string, rel: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      const path = join(dir, e.name);
      if (e.isDirectory()) await walk(path, relPath);
      else if (e.isFile() && e.name.endsWith('.mlir')) files.push(await probeFile(path, relPath));
    }
  }
  await walk(root, '');
  return files;
}

async function probeFile(path: string, relPath: string): Promise<TreeFileInfo> {
  const handle = await open(path, 'r');
  try {
    const [info, buffer] = await Promise.all([stat(path), readPrefix(handle)]);
    const lines = buffer.toString('utf8').split(/\r?\n/);
    const firstLine = lines[0] ?? '';
    const start = isHeaderLine(firstLine) ? 1 : 0;
    // The last line may be cut off by the probe size; skip it.
    const firstOpLine = lines
      .slice(start, -1)
      .find((l) => /^[A-Za-z_"%]/.test(l) && !/^[#!]/.test(l));
    return { relPath, mtimeMs: info.mtimeMs, firstLine, firstOpLine };
  } finally {
    await handle.close();
  }
}

async function readPrefix(handle: Awaited<ReturnType<typeof open>>): Promise<Buffer> {
  const buffer = Buffer.alloc(PROBE_BYTES);
  const { bytesRead } = await handle.read(buffer, 0, PROBE_BYTES, 0);
  return buffer.subarray(0, bytesRead);
}
