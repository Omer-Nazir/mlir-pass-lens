import * as vscode from 'vscode';
import { isTopLevelModuleScope } from '../../core/dump/header';
import type { PassEntry } from '../../core/passes/passEntries';
import type { GroupNode } from '../../core/passes/passTree';

/** Each row type looks different: phases, runs over several ops, single ops, passes. */
export function groupIcon(group: GroupNode): vscode.ThemeIcon {
  switch (group.role) {
    case 'phase':
      return new vscode.ThemeIcon(
        'extensions',
        new vscode.ThemeColor('mlirPassLens.phaseIconForeground'),
      );
    case 'run':
      return new vscode.ThemeIcon('layers', new vscode.ThemeColor('charts.blue'));
    case 'op':
      return opIcon(group.scope.opName);
  }
}

/** Two kinds: code that passes rewrite (functions, initializers) and ops that hold other ops. */
function opIcon(opName: string): vscode.ThemeIcon {
  const kind = opName.slice(opName.lastIndexOf('.') + 1);
  const isCode = kind.endsWith('func') || kind === 'function' || kind === 'initializer';
  return isCode
    ? new vscode.ThemeIcon('symbol-method', new vscode.ThemeColor('symbolIcon.methodForeground'))
    : new vscode.ThemeIcon('symbol-class', new vscode.ThemeColor('symbolIcon.classForeground'));
}

/**
 * A pass on the top-level op saw the whole program: a tree. Other passes get
 * a dot, hollow when shown only because unchanged passes are shown.
 */
export function entryIcon(entry: PassEntry, dimmed: boolean): vscode.ThemeIcon {
  if (entry.primary.header.failed || entry.before?.header.failed) {
    return new vscode.ThemeIcon('error', new vscode.ThemeColor('list.errorForeground'));
  }
  if (entry.isContainer) return new vscode.ThemeIcon('package');
  if (entry.primary.isInput) return new vscode.ThemeIcon('file-code');
  const scope = entry.primary.header.scope;
  if (!scope || isTopLevelModuleScope(scope)) return new vscode.ThemeIcon('list-tree');
  return new vscode.ThemeIcon(dimmed ? 'circle-small' : 'circle-small-filled');
}
