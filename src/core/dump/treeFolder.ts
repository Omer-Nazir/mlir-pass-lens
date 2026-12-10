import { type DumpHeader, isHeaderLine, parseHeader, type Scope, UNKNOWN_PASS } from './header';

/** What the reader learned about one `.mlir` file in a tree folder. */
export interface TreeFileInfo {
  /** Path relative to the tree root, `/`-separated. */
  relPath: string;
  mtimeMs: number;
  /** The first line of the file, if any. */
  firstLine: string;
  /** The first column-0 op line after the header, used to decode the folder name. */
  firstOpLine: string | undefined;
}

export interface TreeDump {
  relPath: string;
  /** Number path from the file name; undefined when the name doesn't match. */
  numberPath: number[] | undefined;
  header: DumpHeader;
  /** True when the file starts with a dump header line (to drop it from the text). */
  hasHeaderLine: boolean;
  /** Enclosing scopes from the folder path, outermost first; the last is the dump's scope. */
  scopePath: Scope[];
  /** Its number path is a proper prefix of another dump's. */
  isContainer: boolean;
}

const FILE_NAME = /^(\d+(?:[_-]\d+)*)[_-](.+)\.mlir$/;

export function parseTreeFileName(
  name: string,
): { numberPath: number[]; passArg: string } | undefined {
  const match = FILE_NAME.exec(name);
  if (!match?.[1] || !match[2]) return undefined;
  return { numberPath: match[1].split(/[_-]/).map(Number), passArg: match[2] };
}

const NO_SYMBOL = '_no-symbol-name';

/**
 * Decodes a `<dialect>_<op>_<symbol>` folder name. Op names lose their dots
 * (`hal.executable.variant` → `hal_executable_variant`), so the split is
 * ambiguous; the op printed at the top of the dump resolves it when it matches.
 */
export function parseScopeFolder(folder: string, firstOpLine: string | undefined): Scope {
  const printedOp = firstOpLine === undefined ? undefined : opNameOfLine(firstOpLine);
  if (printedOp) {
    const prefix = printedOp.replace(/\./g, '_');
    if (folder === prefix + NO_SYMBOL) return { opName: printedOp, symbol: undefined };
    if (folder.startsWith(prefix + '_')) {
      return { opName: printedOp, symbol: folder.slice(prefix.length + 1) };
    }
  }
  if (folder.endsWith(NO_SYMBOL)) {
    return { opName: folder.slice(0, -NO_SYMBOL.length).replace(/_/, '.'), symbol: undefined };
  }
  const parts = folder.split('_');
  if (parts.length < 3) return { opName: folder, symbol: undefined };
  return { opName: `${parts[0]}.${parts[1]}`, symbol: parts.slice(2).join('_') };
}

function opNameOfLine(line: string): string | undefined {
  const match = /^(?:%[^=]*=\s*)?(?:"([\w.$]+)"|([A-Za-z_][\w.$]*))/.exec(line);
  const name = match?.[1] ?? match?.[2];
  if (!name) return undefined;
  return name === 'module' ? 'builtin.module' : name;
}

/** Element-wise numeric order; a nested (longer) path comes before its prefix. */
export function compareNumberPaths(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a[i]! - b[i]!;
    if (d !== 0) return d;
  }
  return b.length - a.length;
}

/** Builds dumps in execution order from the files of a tree folder. */
export function buildTreeDumps(files: readonly TreeFileInfo[]): TreeDump[] {
  const folderScopes = decodeFolders(files);
  const dumps = files.map((f) => toTreeDump(f, folderScopes));
  const matched = dumps.filter((d) => d.numberPath !== undefined);
  const unmatched = dumps.filter((d) => d.numberPath === undefined);
  const mtime = new Map(files.map((f) => [f.relPath, f.mtimeMs]));

  matched.sort(
    (a, b) =>
      compareNumberPaths(a.numberPath!, b.numberPath!) || compareStrings(a.relPath, b.relPath),
  );
  unmatched.sort(
    (a, b) =>
      (mtime.get(a.relPath) ?? 0) - (mtime.get(b.relPath) ?? 0) ||
      compareStrings(a.relPath, b.relPath),
  );
  markContainers(matched);
  return [...matched, ...unmatched];
}

/**
 * Decodes every folder once, using the op printed by a file directly inside
 * it, so a folder above a deeper file decodes the same way as its own files.
 */
function decodeFolders(files: readonly TreeFileInfo[]): Map<string, Scope> {
  const printedOp = new Map<string, string>();
  for (const f of files) {
    const folder = f.relPath.slice(0, Math.max(0, f.relPath.lastIndexOf('/')));
    if (f.firstOpLine !== undefined && !printedOp.has(folder)) printedOp.set(folder, f.firstOpLine);
  }
  const scopes = new Map<string, Scope>();
  for (const f of files) {
    const segments = f.relPath.split('/').slice(0, -1);
    for (let i = 0; i < segments.length; i++) {
      const folder = segments.slice(0, i + 1).join('/');
      if (!scopes.has(folder)) {
        scopes.set(folder, parseScopeFolder(segments[i]!, printedOp.get(folder)));
      }
    }
  }
  return scopes;
}

function toTreeDump(file: TreeFileInfo, folderScopes: Map<string, Scope>): TreeDump {
  const segments = file.relPath.split('/');
  const fileName = segments.pop() ?? '';
  const parsedName = parseTreeFileName(fileName);
  const hasHeaderLine = isHeaderLine(file.firstLine);
  const header: DumpHeader = hasHeaderLine
    ? parseHeader(file.firstLine)
    : {
        when: 'After',
        passName: UNKNOWN_PASS,
        passArg: '',
        options: '',
        scope: undefined,
        failed: false,
      };
  if (!header.passArg && parsedName) header.passArg = parsedName.passArg;

  const scopePath = segments.map((_, i) => folderScopes.get(segments.slice(0, i + 1).join('/'))!);
  if (header.scope) scopePath[scopePath.length - 1] = header.scope;
  else header.scope = scopePath[scopePath.length - 1];

  return {
    relPath: file.relPath,
    numberPath: parsedName?.numberPath,
    header,
    hasHeaderLine,
    scopePath,
    isContainer: false,
  };
}

function markContainers(sorted: TreeDump[]): void {
  const prefixes = new Set<string>();
  for (const d of sorted) {
    const path = d.numberPath!;
    for (let len = 1; len < path.length; len++) prefixes.add(path.slice(0, len).join('_'));
  }
  for (const d of sorted) d.isContainer = prefixes.has(d.numberPath!.join('_'));
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
