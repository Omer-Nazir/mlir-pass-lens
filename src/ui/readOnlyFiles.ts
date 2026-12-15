import * as vscode from 'vscode';

/**
 * Read-only documents whose text the extension makes, as files of their own
 * URI scheme. A TextDocumentContentProvider would be less code, but VS Code
 * can't save a tab on one, so it closes them all when the window reloads;
 * tabs on files, and diffs of them, come back by themselves.
 */
export abstract class ReadOnlyFiles implements vscode.FileSystemProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.changed.event;
  private readonly created = Date.now();
  /** When each file changed, if it has: VS Code reads a file again only if its time moved. */
  private readonly changedAt = new Map<string, number>();
  private readonly registration: vscode.Disposable;

  constructor(scheme: string) {
    this.registration = vscode.workspace.registerFileSystemProvider(scheme, this, {
      isReadonly: true,
      isCaseSensitive: true,
    });
  }

  /** The text of a file; after a reload it is asked for as soon as its tab shows. */
  protected abstract textOf(uri: vscode.Uri): Promise<string>;

  /** The file's text changed: VS Code reads it again. */
  protected fileChanged(uri: vscode.Uri): void {
    const key = uri.toString();
    this.changedAt.set(key, Math.max(Date.now(), this.mtime(key) + 1));
    this.changed.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }

  private mtime(key: string): number {
    return this.changedAt.get(key) ?? this.created;
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    return {
      type: vscode.FileType.File,
      ctime: this.created,
      mtime: this.mtime(uri.toString()),
      // Not known without making the text; VS Code uses it only to warn about huge files.
      size: 0,
    };
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    return Buffer.from(await this.textOf(uri), 'utf8');
  }

  watch(): vscode.Disposable {
    // Changes are reported whether or not a file is watched.
    return new vscode.Disposable(() => undefined);
  }

  readDirectory(): [string, vscode.FileType][] {
    return [];
  }

  createDirectory(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  writeFile(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  delete(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  rename(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  dispose(): void {
    this.registration.dispose();
    this.changed.dispose();
  }
}
