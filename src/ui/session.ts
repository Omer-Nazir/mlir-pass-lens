import * as vscode from 'vscode';
import type { Dump } from '../core/dump/dump';
import { type LoadedSource, loadDumpFile, loadDumpFolder } from '../core/dump/loadSource';
import { markContainerPasses } from '../core/passes/containerPasses';
import { buildPassEntries, type PassEntry } from '../core/passes/passEntries';
import { assignPhases, type PhaseAssignment } from '../core/phases/assignPhases';
import { selectProfile } from '../core/phases/profile';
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
  private readonly entryByDump = new Map<Dump, PassEntry>();
  private readonly interleavingNoticeShown = new Set<string>();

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
    if (!source) {
      void vscode.window.showErrorMessage(`No pass dumps found in ${path}.`);
      return false;
    }
    this.source = source;
    this.entries = buildPassEntries(source.dumps);
    this.phases = undefined;
    const passArgs = source.dumps.map((d) => d.header.passArg);
    const profile = selectProfile(userProfiles(), builtInProfiles(), passArgs);
    if (profile) {
      this.phases = assignPhases(source.dumps, profile);
      if (profile.containerPasses) {
        markContainerPasses(this.entries, source.dumps, profile.containerPasses);
      }
    }
    this.entryByDump.clear();
    for (const entry of this.entries) {
      if (entry.before) this.entryByDump.set(entry.before, entry);
      if (entry.after) this.entryByDump.set(entry.after, entry);
    }
    this.generation++;
    this.changed.fire();
    this.remindAboutThreading(source);
    return true;
  }

  private remindAboutThreading(source: LoadedSource): void {
    if (!source.interleaved || this.interleavingNoticeShown.has(source.path)) return;
    this.interleavingNoticeShown.add(source.path);
    void vscode.window.showInformationMessage(
      'Dumps for different scopes interleave. Run with --mlir-disable-threading for a reliable order.',
    );
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
