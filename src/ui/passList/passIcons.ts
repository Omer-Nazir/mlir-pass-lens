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

/** The outline's symbol icon for the kind of op, by its usual role in a pipeline. */
function opIcon(opName: string): vscode.ThemeIcon {
  const symbol = (name: string, color: string): vscode.ThemeIcon =>
    new vscode.ThemeIcon(`symbol-${name}`, new vscode.ThemeColor(`symbolIcon.${color}Foreground`));
  const kind = opName.slice(opName.lastIndexOf('.') + 1);
  if (kind.endsWith('func') || kind === 'function') return symbol('method', 'method');
  if (kind === 'initializer') return symbol('constructor', 'constructor');
  if (kind.endsWith('executable')) return symbol('class', 'class');
  if (kind === 'variant') return symbol('interface', 'interface');
  if (kind.endsWith('module')) return symbol('namespace', 'namespace');
  return symbol('misc', 'object');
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
