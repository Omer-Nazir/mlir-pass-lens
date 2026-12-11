import * as vscode from 'vscode';
import { isRecord } from '../core/typeGuards';
import { setContext } from './contextKeys';
import type { Session } from './session';

export interface RecentDump {
  kind: 'file' | 'folder';
  path: string;
}

const RECENT_KEY = 'mlirPassLens.recentDumps';
const OPEN_KEY = 'mlirPassLens.openDump';
const MAX_RECENT = 10;

/**
 * Dumps opened before, across workspaces, and the one open in this
 * workspace, so a reload brings it back. Closing a dump forgets it here;
 * shutting the window down doesn't, since the session only reports closes.
 */
export class RecentDumps implements vscode.Disposable {
  private readonly listener: vscode.Disposable;

  constructor(
    private readonly global: vscode.Memento,
    private readonly workspace: vscode.Memento,
    session: Session,
  ) {
    this.listener = session.onDidChange(() => {
      const source = session.source;
      void this.setOpen(source && { kind: source.kind, path: source.path });
    });
    this.updateContext();
  }

  list(): RecentDump[] {
    const stored: unknown = this.global.get(RECENT_KEY);
    return Array.isArray(stored) ? stored.filter(isRecentDump) : [];
  }

  /** The dump open when this workspace's window last closed. */
  lastOpen(): RecentDump | undefined {
    const stored: unknown = this.workspace.get(OPEN_KEY);
    return isRecentDump(stored) ? stored : undefined;
  }

  async remove(path: string): Promise<void> {
    await this.global.update(
      RECENT_KEY,
      this.list().filter((d) => d.path !== path),
    );
    this.updateContext();
  }

  private async setOpen(dump: RecentDump | undefined): Promise<void> {
    await this.workspace.update(OPEN_KEY, dump);
    if (!dump) return;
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

function isRecentDump(value: unknown): value is RecentDump {
  return (
    isRecord(value) &&
    (value['kind'] === 'file' || value['kind'] === 'folder') &&
    typeof value['path'] === 'string'
  );
}
