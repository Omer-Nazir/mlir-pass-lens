import * as vscode from 'vscode';
import { scopeLabel } from '../../core/dump/header';
import type { PassEntry } from '../../core/passes/passEntries';
import type { PhaseReason } from '../../core/phases/assignPhases';
import {
  buildPassTree,
  type EntryNode,
  type GroupingMode,
  type GroupNode,
  type PassNode,
} from '../../core/passes/passTree';
import { dumpFilePath } from '../../core/dump/loadSource';
import { entryTitle, logUri } from '../dumpDocuments';
import type { Session } from '../session';

export interface LogNode {
  kind: 'log';
}

export type PassListElement = PassNode | LogNode;

const DIM_SCHEME = 'mlir-pass-lens-dim';

export class PassListProvider implements vscode.TreeDataProvider<PassListElement> {
  private readonly changed = new vscode.EventEmitter<PassListElement | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private roots: PassListElement[] = [];
  private readonly parents = new Map<PassListElement, PassListElement>();
  hiddenCount = 0;
  /** Filter terms; while non-empty, group ids live in their own namespace (see groupId). */
  filter: string[] = [];
  /** Bumped by Collapse All so every group gets a fresh, collapsed id. */
  private collapseEpoch = 0;

  /** The chosen mode; `auto` resolves per source (SPEC §3.2). */
  mode: GroupingMode | 'auto' = 'auto';
  showUnchanged = false;

  constructor(private readonly session: Session) {}

  refresh(): void {
    const tree = buildPassTree(this.session.entries, {
      mode: this.effectiveMode(),
      showUnchanged: this.showUnchanged,
      phases: this.session.phases,
      filter: this.filter,
    });
    this.hiddenCount = tree.hiddenCount;
    this.roots = this.session.source?.log.length ? [...tree.nodes, { kind: 'log' }] : tree.nodes;
    this.parents.clear();
    const index = (nodes: readonly PassNode[], parent: PassNode | undefined): void => {
      for (const node of nodes) {
        if (parent) this.parents.set(node, parent);
        if (node.kind === 'group') index(node.children, node);
      }
    };
    index(tree.nodes, undefined);
    this.changed.fire(undefined);
  }

  collapseAll(): void {
    this.collapseEpoch++;
    this.refresh();
  }

  getParent(element: PassListElement): PassListElement | undefined {
    return this.parents.get(element);
  }

  /** Finds the visible node of the entry whose primary dump has this index. */
  findEntry(dumpIndex: number): PassListElement | undefined {
    const search = (nodes: readonly PassListElement[]): PassListElement | undefined => {
      for (const node of nodes) {
        if (node.kind === 'entry' && node.entry.primary.index === dumpIndex) return node;
        if (node.kind === 'group') {
          const found = search(node.children);
          if (found) return found;
        }
      }
      return undefined;
    };
    return search(this.roots);
  }

  /**
   * VS Code remembers expansion per id. Filtering uses separate ids (all
   * expanded), so clearing the filter brings back the earlier expansion
   * state; Collapse All moves to fresh ids that start collapsed.
   */
  private groupItem(group: GroupNode): vscode.TreeItem {
    const filtering = this.filter.length > 0;
    const collapsed = !filtering && this.collapseEpoch > 0;
    const item = new vscode.TreeItem(
      group.label,
      collapsed
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.Expanded,
    );
    item.id = filtering ? `filter:${group.id}` : `${this.collapseEpoch}:${group.id}`;
    item.contextValue = 'passGroup';
    item.description = groupDescription(group);
    return item;
  }

  /** Phase modes are only offered when a profile applies. */
  effectiveMode(): GroupingMode {
    const hasPhases = this.session.phases !== undefined;
    if (this.mode === 'auto') return hasPhases ? 'phase-scope' : 'flat';
    if ((this.mode === 'phase' || this.mode === 'phase-scope') && !hasPhases) return 'flat';
    return this.mode;
  }

  getChildren(element?: PassListElement): PassListElement[] {
    if (!element) return this.roots;
    return element.kind === 'group' ? element.children : [];
  }

  getTreeItem(element: PassListElement): vscode.TreeItem {
    if (element.kind === 'log') return this.logItem();
    if (element.kind === 'group') return this.groupItem(element);
    return this.entryItem(element);
  }

  private logItem(): vscode.TreeItem {
    const item = new vscode.TreeItem('Log', vscode.TreeItemCollapsibleState.None);
    item.id = 'log';
    item.iconPath = new vscode.ThemeIcon('output');
    item.tooltip = 'Diagnostics, timing report and other text that is not IR';
    item.command = {
      command: 'vscode.open',
      title: 'Open Log',
      arguments: [logUri(this.session)],
    };
    return item;
  }

  private entryItem(node: EntryNode): vscode.TreeItem {
    const { entry } = node;
    const header = entry.primary.header;
    const item = new vscode.TreeItem(entryTitle(entry), vscode.TreeItemCollapsibleState.None);
    item.id = `entry:${entry.primary.index}`;
    item.description = scopeLabel(header.scope);
    item.tooltip = this.entryTooltip(entry);
    item.iconPath = entryIcon(entry);
    if (node.dimmed) item.resourceUri = vscode.Uri.from({ scheme: DIM_SCHEME, path: item.id });
    item.contextValue = [
      'passEntry',
      entry.before && entry.after ? 'paired' : '',
      entry.before ? 'hasBefore' : '',
      entry.after ? 'hasAfter' : '',
    ]
      .filter(Boolean)
      .join(' ');
    item.command = { command: 'mlirPassLens.openPass', title: 'Open', arguments: [node] };
    return item;
  }

  private entryTooltip(entry: PassEntry): vscode.MarkdownString {
    const header = entry.primary.header;
    const lines = [`**${header.passName}**`];
    if (header.options) lines.push(`Options: \`${header.options}\``);
    lines.push(`Scope: ${scopeLabel(header.scope) || 'top level'}`);
    const source = this.session.source;
    if (source) lines.push(`File: ${dumpFilePath(source, entry.primary)}`);
    if (entry.primary.numberPath) lines.push(`Number path: ${entry.primary.numberPath.join('_')}`);
    const phase = this.session.phases?.byDump[entry.primary.index];
    if (phase) lines.push(`Phase: ${phase.phase} (${phaseReasonText(phase.reason)})`);
    if (entry.isContainer) lines.push('Container: repeats the changes of its nested passes');
    else if (entry.unchanged) lines.push('Unchanged');
    if (header.failed) lines.push('Failed');
    const md = new vscode.MarkdownString(lines.join('\n\n'));
    md.supportHtml = false;
    return md;
  }
}

function phaseReasonText(reason: PhaseReason): string {
  switch (reason.kind) {
    case 'rule':
      return `rule \`${reason.rule.match.source}\``;
    case 'heldBack':
      return `inherited; rule \`${reason.rule.match.source}\` matched ${reason.rule.phase}, but look-ahead held it back`;
    case 'inherited':
      return 'inherited';
  }
}

export function groupDescription(group: GroupNode): string {
  const passes = `${group.passCount} ${group.passCount === 1 ? 'pass' : 'passes'}`;
  return group.hiddenCount > 0 ? `${passes} · ${group.hiddenCount} unchanged hidden` : passes;
}

function entryIcon(entry: PassEntry): vscode.ThemeIcon {
  if (entry.primary.header.failed || entry.before?.header.failed) {
    return new vscode.ThemeIcon('error', new vscode.ThemeColor('list.errorForeground'));
  }
  if (entry.isContainer) return new vscode.ThemeIcon('package');
  if (entry.primary.isInput) return new vscode.ThemeIcon('file-code');
  return new vscode.ThemeIcon(entry.before && entry.after ? 'diff' : 'circle-small');
}

/** Dims unchanged passes and containers when they are shown. */
export class DimmedEntryDecorations implements vscode.FileDecorationProvider {
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== DIM_SCHEME) return undefined;
    return { color: new vscode.ThemeColor('list.deemphasizedForeground') };
  }
}
