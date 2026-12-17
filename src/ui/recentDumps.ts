import * as vscode from 'vscode';
import { isRecord } from '../core/typeGuards';
import { setContext } from './contextKeys';
import type { Load, SavedSource, Session, SourcePath } from './session';

const RECENT_KEY = 'mlirPassLens.recentDumps';
const OPEN_KEY = 'mlirPassLens.openDump';
const MAX_RECENT = 10;

/**
 * Dumps opened before, across workspaces, and the ones open in this
 * workspace, so a reload brings them back. Closing a dump forgets it here;
 * shutting the window down doesn't, since the session only reports closes.
 */
export class RecentDumps implements vscode.Disposable {
  private readonly listener: vscode.Disposable;

  constructor(
    private readonly global: vscode.Memento,
    private readonly workspace: vscode.Memento,
    session: Session,
  ) {
    this.listener = session.onDidChange(({ opened }) => {
      void this.workspace.update(OPEN_KEY, session.toSave());
      if (opened) void this.add({ kind: opened.source.kind, path: opened.source.path });
    });
    this.updateContext();
  }

  list(): SourcePath[] {
    const stored: unknown = this.global.get(RECENT_KEY);
    return Array.isArray(stored) ? stored.filter(isSourcePath) : [];
  }

  /** The dumps open when this workspace's window last closed. */
  lastOpen(): SavedSource[] {
    const stored: unknown = this.workspace.get(OPEN_KEY);
    // Version 1.0 had one dump open, and kept it on its own.
    const all: unknown[] = Array.isArray(stored) ? stored : [stored];
    return all.filter(isSourcePath).map((saved) => {
      const { kind, path } = saved;
      const load: unknown = 'load' in saved ? saved.load : undefined;
      return isLoad(load) ? { kind, path, load } : { kind, path };
    });
  }

  async remove(path: string): Promise<void> {
    await this.global.update(
      RECENT_KEY,
      this.list().filter((d) => d.path !== path),
    );
    this.updateContext();
  }

  private async add(dump: SourcePath): Promise<void> {
    const rest = this.list().filter((d) => d.path !== dump.path);
    await this.global.update(RECENT_KEY, [dump, ...rest].slice(0, MAX_RECENT));
    this.updateContext();
  }

  private updateContext(): void {
    void setContext('mlirPassLens.hasRecentDumps', this.list().length > 0);
  }

  dispose(): void {
    this.listener.dispose();
  }
}

function isLoad(value: unknown): value is Load {
  return (
    isRecord(value) &&
    typeof value['generation'] === 'number' &&
    typeof value['contents'] === 'string'
  );
}

function isSourcePath(value: unknown): value is SourcePath {
  return (
    isRecord(value) &&
    (value['kind'] === 'file' || value['kind'] === 'folder') &&
    typeof value['path'] === 'string'
  );
}
