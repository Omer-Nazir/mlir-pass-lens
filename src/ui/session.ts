import { createHash } from 'node:crypto';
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

/** The one loaded dump source and its pass entries. Loading another replaces it. */
export class Session implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  source: LoadedSource | undefined;
  entries: PassEntry[] = [];
  /** Phases from the first profile that applies, if any. */
  phases: PhaseAssignment | undefined;
  /**
   * New on every load, so URIs of replaced dumps never resolve to new content.
   * Made from the time: no window of this workspace had it before.
   */
  generation = 0;
  contents = '';
  /** Settles when the dump open before the window reloaded is loaded again, if there was one. */
  restored: Promise<unknown> = Promise.resolve();
  private entryByDump = new Map<Dump, PassEntry>();
  /** Settles when the pass list shows the last change. Set by the pass list. */
  listed: () => Promise<void> = () => Promise.resolve();
  /** Stops the load in progress, if there is one. */
  private loading: AbortController | undefined;
  private readonly interleavingNoticeShown = new Set<string>();
  private readonly configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('mlirPassLens.phaseProfiles')) this.reanalyze();
  });

  async loadFile(path: string): Promise<boolean> {
    return this.load((signal) => loadDumpFile(path, signal), path);
  }

  async loadFolder(path: string): Promise<boolean> {
    return this.load((signal) => loadDumpFolder(path, signal), path);
  }

  /**
   * Loads the source that was open before the window reloaded. If it still
   * holds the same dumps, it keeps its generation, so their URIs resolve.
   */
  restore(source: { kind: 'file' | 'folder'; path: string }, load?: Load): Promise<boolean> {
    const { kind, path } = source;
    return this.load(
      (signal) => (kind === 'file' ? loadDumpFile(path, signal) : loadDumpFolder(path, signal)),
      path,
      load,
    );
  }

  async reload(): Promise<boolean> {
    if (!this.source) return false;
    return this.source.kind === 'file'
      ? this.loadFile(this.source.path)
      : this.loadFolder(this.source.path);
  }

  /** Unloads the source; documents of its dumps no longer resolve. */
  close(): void {
    if (!this.source) return;
    this.source = undefined;
    this.entries = [];
    this.phases = undefined;
    this.entryByDump = new Map();
    this.nextGeneration();
    this.changed.fire();
  }

  entryOf(dump: Dump): PassEntry | undefined {
    return this.entryByDump.get(dump);
  }

  dumpAt(generation: number, index: number): Dump | undefined {
    return generation === this.generation ? this.source?.dumps[index] : undefined;
  }

  private load(
    read: (signal: AbortSignal) => Promise<LoadedSource | undefined>,
    path: string,
    before?: Load,
  ): Promise<boolean> {
    // Loads can overlap (a restored dump still loading when another is opened):
    // the last one asked for wins, and the others stop.
    this.loading?.abort();
    const loading = new AbortController();
    this.loading = loading;
    const loaded = this.readAndShow(() => read(loading.signal), loading.signal, path, before);
    showLoading(
      path,
      loaded.then((changed) => (changed ? this.listed() : undefined)),
    );
    return loaded;
  }

  private async readAndShow(
    read: () => Promise<LoadedSource | undefined>,
    signal: AbortSignal,
    path: string,
    before: Load | undefined,
  ): Promise<boolean> {
    let source: LoadedSource | undefined;
    try {
      source = await read();
    } catch (error) {
      if (!signal.aborted)
        void vscode.window.showErrorMessage(`Could not read ${path}: ${errorText(error)}`);
      return false;
    }
    if (signal.aborted) return false;
    if (!source || source.dumps.length === 0) {
      void vscode.window.showErrorMessage(`No pass dumps found in ${path}.`);
      return false;
    }
    this.source = source;
    this.analyze(source);
    this.contents = contentsOf(source);
    if (before?.contents === this.contents) this.generation = before.generation;
    else this.nextGeneration();
    this.changed.fire();
    this.remindAboutThreading(source);
    return true;
  }

  private nextGeneration(): void {
    this.generation = Math.max(Date.now(), this.generation + 1);
  }

  private analyze(source: LoadedSource): void {
    const analysis = analyzeDumps(source.dumps, userProfiles(), builtInProfiles());
    this.entries = analysis.entries;
    this.phases = analysis.phases;
    this.entryByDump = analysis.entryOf;
  }

  /** Phase profiles changed: regroup the loaded dumps without reading them again. */
  private reanalyze(): void {
    if (!this.source) return;
    this.analyze(this.source);
    this.changed.fire();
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
