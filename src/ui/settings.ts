import * as vscode from 'vscode';

/**
 * Remembers a choice in the scope where the setting is currently defined,
 * so a workspace value isn't left silently overriding a user-level write.
 */
export function updateSetting(key: string, value: unknown): Thenable<void> {
  const config = vscode.workspace.getConfiguration('mlirPassLens');
  const info = config.inspect(key);
  const target =
    info?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : info?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
  return config.update(key, value, target);
}

export function readSetting<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration('mlirPassLens').get<T>(key, fallback);
}
