import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { type LoadedSource, loadDumpFile, loadDumpFolder } from '../core/dump/loadSource';
import { analyzeDumps } from '../core/passes/analyzeDumps';
import type { PassEntry } from '../core/passes/passEntries';
import type { PhaseAssignment } from '../core/phases/assignPhases';
import { showLoading } from './loadProgress';
import { builtInProfiles, userProfiles } from './phaseProfiles';

/** Which load of a source it was, so that dump URIs from before a window reload resolve again. */
export interface Load {
  generation: number;
  /** Hash of what the dumps hold. */
  contents: string;
}

/** A dump file or folder to load. */
export interface SourcePath {
  kind: 'file' | 'folder';
  path: string;
}

/** An open source as kept with the workspace, and which load of it its tabs show. */
export interface SavedSource extends SourcePath {
  load?: Load;
}

/** One open dump file or folder and its pass entries. A reload puts a new one in its place. */
export interface OpenSource extends Load {
  readonly source: LoadedSource;
  /** `source.path` without symbolic links: what tells whether a source is open already. */
  readonly realPath: string;
  /** Its place in the list. A reload keeps it, and no other source of this window ever has it. */
  readonly order: number;
  /** The generations it had before it was reloaded: tabs from then are still its own. */
  readonly earlier: readonly number[];
  entries: PassEntry[];
  /** Phases from the first profile that applies, if any. */
  phases: PhaseAssignment | undefined;
}

export interface SessionChange {
  /** The source the user opened or reloaded, if that is the change. */
  opened?: OpenSource;
}

/** A load in progress. */
interface Loading {
  saved: SavedSource;
  /** The source was open before the window reloaded. */
  restoring: boolean;
  order: number;
  abort: AbortController;
  done: Promise<OpenSource | undefined>;
}

/** The open dump files and folders. Opening one adds it; opening it again reloads it. */
export class Session implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<SessionChange>();
  readonly onDidChange = this.changed.event;

  /** In the order they were opened. */
  sources: readonly OpenSource[] = [];
  /** Settles when the pass list shows the last change. Set by the pass list. */
  listed: () => Promise<void> = () => Promise.resolve();
  private readonly loads = new Map<string, Loading>();
  private nextOrder = 0;
  private lastGeneration = 0;
  private readonly interleavingNoticeShown = new Set<string>();
  private readonly configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('mlirPassLens.phaseProfiles')) this.reanalyze();
  });

  /** Opens a source, or reloads it if it is open; undefined if that failed or a later load of it took over. */
  open(path: SourcePath): Promise<OpenSource | undefined> {
    return this.load(path, false);
  }

  async reload(open: OpenSource): Promise<OpenSource | undefined> {
    const current = this.latest(open);
    if (!current) return undefined;
    const { kind, path } = current.source;
    return this.open({ kind, path });
  }

  /**
   * Loads the sources that were open before the window reloaded; one that is
   * gone from disk is left out. One that still holds the same dumps keeps its
   * generation, so their URIs resolve.
   */
  restore(saved: readonly SavedSource[]): void {
    this.lastGeneration = Math.max(0, ...saved.map((s) => s.load?.generation ?? 0));
    for (const source of saved) void this.load(source, true);
  }

  /** Settles when the source that had this generation before the window reloaded is loaded again. */
  async restored(generation: number): Promise<void> {
    for (const { saved, restoring, done } of this.loads.values())
      if (restoring && saved.load?.generation === generation) await done;
  }

  /** Whether sources from before a window reload are still loading. */
  get restoring(): boolean {
    return [...this.loads.values()].some((l) => l.restoring);
  }

  /** Unloads a source; documents of its dumps no longer resolve. */
  close(open: OpenSource): void {
    const current = this.latest(open);
    if (!current) return;
    // Else a reload in progress would bring it back.
    const { path } = current.source;
    this.loads.get(path)?.abort.abort();
    this.loads.delete(path);
    this.sources = this.sources.filter((s) => s !== current);
    this.changed.fire({});
  }

  /** What is listed in a source's place now: a reload may have ended since it was looked up. */
  private latest({ order }: OpenSource): OpenSource | undefined {
    return this.sources.find((s) => s.order === order);
  }

  /** The open source a dump belongs to; undefined once it is closed or reloaded. */
  sourceOf(dump: Dump): OpenSource | undefined {
    return this.sources.find((s) => s.source.dumps[dump.index] === dump);
  }

  /** The open sources to bring back after a window reload, the ones still coming back too. */
  toSave(): SavedSource[] {
    const open = this.sources.map(({ source, order, generation, contents }) => ({
      order,
      saved: { kind: source.kind, path: source.path, load: { generation, contents } },
    }));
    const restoring = [...this.loads.values()].filter((l) => l.restoring);
    return [...open, ...restoring].sort((a, b) => a.order - b.order).map(({ saved }) => saved);
  }

  private load(saved: SavedSource, restoring: boolean): Promise<OpenSource | undefined> {
    const { path } = saved;
    const running = this.loads.get(path);
    // It is being read anyway, and its tabs wait for that load.
    if (running?.restoring) return running.done;
    running?.abort.abort();
    const loading: Loading = {
      saved,
      restoring,
      order: running?.order ?? this.nextOrder++,
      abort: new AbortController(),
      done: Promise.resolve(undefined),
    };
    this.loads.set(path, loading);
    loading.done = this.readAndAdd(loading);
    showLoading(
      path,
      loading.done.then((open) => (open ? this.listed() : undefined)),
    );
    return loading.done;
  }

  private async readAndAdd(loading: Loading): Promise<OpenSource | undefined> {
    const { saved, restoring, abort } = loading;
    const { path } = saved;
    // One that is gone after a window reload is no error.
    const source =
      restoring && !(await exists(path)) ? undefined : await readSource(saved, abort.signal);
    const realPath = source && (await realpath(source.path).catch(() => source.path));
    // A later load of it took over, or it was closed.
    if (abort.signal.aborted) return undefined;
    this.loads.delete(path);
    if (!source || realPath === undefined) return undefined;
    const open = this.add(source, realPath, loading);
    this.changed.fire(restoring ? {} : { opened: open });
    this.remindAboutThreading(source);
    return open;
  }

  /** Adds a source to the list, or puts it in the place of the one it is a new load of. */
  private add(source: LoadedSource, realPath: string, { saved, order }: Loading): OpenSource {
    const before = this.sources.find(
      (s) => s.source.path === source.path || s.realPath === realPath,
    );
    const contents = contentsOf(source);
    const same = saved.load?.contents === contents ? saved.load : undefined;
    const open: OpenSource = {
      source,
      realPath,
      order: before?.order ?? order,
      earlier: before ? [...before.earlier, before.generation] : [],
      generation: same?.generation ?? this.nextGeneration(),
      contents,
      ...analyze(source),
    };
    this.sources = [...this.sources.filter((s) => s !== before), open].sort(
      (a, b) => a.order - b.order,
    );
    return open;
  }

  /**
   * New on every load, so URIs of replaced dumps never resolve to new content.
   * Made from the time: no window of this workspace had it before.
   */
  private nextGeneration(): number {
    this.lastGeneration = Math.max(Date.now(), this.lastGeneration + 1);
    return this.lastGeneration;
  }

  /** Phase profiles changed: regroup the loaded dumps without reading them again. */
  private reanalyze(): void {
    if (this.sources.length === 0) return;
    for (const open of this.sources) Object.assign(open, analyze(open.source));
    this.changed.fire({});
  }

  private remindAboutThreading(source: LoadedSource): void {
    if (!source.interleaved || this.interleavingNoticeShown.has(source.path)) return;
    this.interleavingNoticeShown.add(source.path);
    void vscode.window.showInformationMessage(
      'Dumps for different scopes interleave. Run with --mlir-disable-threading for a reliable order.',
    );
  }

  dispose(): void {
    this.configListener.dispose();
    this.changed.dispose();
  }
}

/** Reads a source, telling the user why when there is nothing to show; undefined then or once aborted. */
async function readSource(
  { kind, path }: SourcePath,
  signal: AbortSignal,
): Promise<LoadedSource | undefined> {
  let problem = `No pass dumps found in ${path}.`;
  try {
    const source = await (kind === 'file' ? loadDumpFile : loadDumpFolder)(path, signal);
    if (source && source.dumps.length > 0) return source;
  } catch (error) {
    problem = `Could not read ${path}: ${errorText(error)}`;
  }
  if (!signal.aborted) void vscode.window.showErrorMessage(problem);
  return undefined;
}

function analyze(source: LoadedSource): Pick<OpenSource, 'entries' | 'phases'> {
  return analyzeDumps(source.dumps, userProfiles(), builtInProfiles());
}

/** Hash of the dumps in order: their passes, scopes and text (locations aside). */
function contentsOf(source: LoadedSource): string {
  const hash = createHash('sha1');
  for (const { header, scopeKey, fingerprint } of source.dumps)
    hash.update(JSON.stringify([header.passArg, header.when, scopeKey, fingerprint]));
  return hash.digest('base64');
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    // Gone or unreadable: either way it can't be opened.
    return false;
  }
}
