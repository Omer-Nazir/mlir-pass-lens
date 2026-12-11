import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { type LoadedSource, loadDumpFile, loadDumpFolder } from '../core/dump/loadSource';
import { analyzeDumps } from '../core/passes/analyzeDumps';
import type { PassEntry } from '../core/passes/passEntries';
import type { PhaseAssignment } from '../core/phases/assignPhases';
import { builtInProfiles, userProfiles } from './phaseProfiles';

/** The one loaded dump source and its pass entries. Loading another replaces it. */
export class Session implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  source: LoadedSource | undefined;
  entries: PassEntry[] = [];
  /** Phases from the first profile that applies, if any. */
  phases: PhaseAssignment | undefined;
  /** Bumped on every load, so URIs of replaced dumps never resolve to new content. */
  generation = 0;
  private entryByDump = new Map<Dump, PassEntry>();
  private loadRequest = 0;
  private readonly interleavingNoticeShown = new Set<string>();
  private readonly configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('mlirPassLens.phaseProfiles')) this.reanalyze();
  });

  async loadFile(path: string): Promise<boolean> {
    return this.load(() => loadDumpFile(path), path);
  }

  async loadFolder(path: string): Promise<boolean> {
    return this.load(() => loadDumpFolder(path), path);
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
    this.generation++;
    this.changed.fire();
  }

  entryOf(dump: Dump): PassEntry | undefined {
    return this.entryByDump.get(dump);
  }

  dumpAt(generation: number, index: number): Dump | undefined {
    return generation === this.generation ? this.source?.dumps[index] : undefined;
  }

  private async load(
    read: () => Promise<LoadedSource | undefined>,
    path: string,
  ): Promise<boolean> {
    // Loads can overlap (a restored dump still loading when another is opened):
    // the last one asked for wins.
    const request = ++this.loadRequest;
    let source: LoadedSource | undefined;
    try {
      source = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: 'Loading pass dumps' },
        read,
      );
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not read ${path}: ${errorText(error)}`);
      return false;
    }
    if (request !== this.loadRequest) return false;
    if (!source || source.dumps.length === 0) {
      void vscode.window.showErrorMessage(`No pass dumps found in ${path}.`);
      return false;
    }
    this.source = source;
    this.analyze(source);
    this.generation++;
    this.changed.fire();
    this.remindAboutThreading(source);
    return true;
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

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
