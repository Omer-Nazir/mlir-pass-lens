import { basename } from 'node:path';
import * as vscode from 'vscode';
import { isTopLevelModuleScope, scopeLabel } from '../../core/dump/header';
import type { PassEntry } from '../../core/passes/passEntries';
import type { PhaseReason } from '../../core/phases/assignPhases';
import {
  buildPassTree,
  type EntryNode,
  type GroupingMode,
  type GroupNode,
  type PassNode,
  resolveMode,
  TOP_LEVEL,
} from '../../core/passes/passTree';
import { dumpFilePath } from '../../core/dump/loadSource';
import { entryTitle, logUri } from '../dumpDocuments';
import { entryIcon, groupIcon } from './passIcons';
import type { Session } from '../session';

export interface LogNode {
  kind: 'log';
}

/** The loaded dump's name, above everything else. */
export interface HeaderNode {
  kind: 'header';
}

/** An empty row between the header and the passes. */
export interface SpacerNode {
  kind: 'spacer';
}

export type PassListElement = PassNode | LogNode | HeaderNode | SpacerNode;

const DIM_SCHEME = 'mlir-pass-lens-dim';
const HEADER_SCHEME = 'mlir-pass-lens-header';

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

  /** The chosen mode; `auto` resolves per source. */
  mode: GroupingMode | 'auto' = 'auto';
  showUnchanged = false;

  constructor(private readonly session: Session) {}

  refresh(): void {
    const tree = buildPassTree(this.session.entries, {
      mode: this.mode,
      showUnchanged: this.showUnchanged,
      phases: this.session.phases,
      filter: this.filter,
    });
    this.hiddenCount = tree.hiddenCount;
    const source = this.session.source;
    this.roots = source
      ? [
          { kind: 'header' },
          { kind: 'spacer' },
          ...tree.nodes,
          ...(source.log.length > 0 ? [{ kind: 'log' as const }] : []),
        ]
      : [];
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
   * Groups start collapsed: big dumps have thousands of passes. VS Code
   * remembers expansion per id. Filtering uses separate ids, all expanded
   * so matches show, and clearing the filter brings back the earlier
   * expansion state; Collapse All moves to fresh ids.
   */
  private groupItem(group: GroupNode): vscode.TreeItem {
    const filtering = this.filter.length > 0;
    const item = new vscode.TreeItem(
      group.label,
      filtering
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.Collapsed,
    );
    item.id = filtering ? `filter:${group.id}` : `${this.collapseEpoch}:${group.id}`;
    item.contextValue = 'passGroup';
    item.description = groupDescription(group);
    item.iconPath = groupIcon(group);
    item.tooltip = groupTooltip(group);
    return item;
  }

  effectiveMode(): GroupingMode {
    return resolveMode(this.mode, this.session.phases !== undefined);
  }

  getChildren(element?: PassListElement): PassListElement[] {
    if (!element) return this.roots;
    return element.kind === 'group' ? element.children : [];
  }

  getTreeItem(element: PassListElement): vscode.TreeItem {
    if (element.kind === 'header') return this.headerItem();
    if (element.kind === 'spacer') return spacerItem();
    if (element.kind === 'log') return this.logItem();
    if (element.kind === 'group') return this.groupItem(element);
    return this.entryItem(element);
  }

  /**
   * The dump's name in its own colour, with the icon theme's icon for it (the
   * URI's name picks the icon; its scheme picks the colour), size and pass
   * count. Clicking it reveals the dump in the Explorer.
   */
  private headerItem(): vscode.TreeItem {
    const source = this.session.source;
    if (!source) return new vscode.TreeItem('');
    const name = basename(source.path);
    const item = new vscode.TreeItem(name, vscode.TreeItemCollapsibleState.None);
    item.id = 'dump-header';
    item.iconPath = source.kind === 'file' ? vscode.ThemeIcon.File : vscode.ThemeIcon.Folder;
    item.resourceUri = vscode.Uri.from({ scheme: HEADER_SCHEME, path: `/${name}` });
    const passes = this.session.entries.filter((e) => e.order > 0 && !e.isContainer).length;
    const parts = [`${passes.toLocaleString('en-US')} ${passes === 1 ? 'pass' : 'passes'}`];
    if (source.byteSize !== undefined) parts.push(formatBytes(source.byteSize));
    item.description = parts.join(' · ');
    item.tooltip = source.path;
    item.contextValue = 'dumpHeader';
    item.command = {
      command: 'revealInExplorer',
      title: 'Reveal in Explorer',
      arguments: [vscode.Uri.file(source.path)],
    };
    return item;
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
    const item = new vscode.TreeItem(entryTitle(entry), vscode.TreeItemCollapsibleState.None);
    item.id = `entry:${entry.primary.index}`;
    item.description = this.entryScope(node);
    item.tooltip = this.entryTooltip(entry);
    item.iconPath = entryIcon(entry, node.dimmed);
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

  /** The pass's scope, unless the top-level op or the group it sits in already says it. */
  private entryScope(node: EntryNode): string {
    const scope = node.entry.primary.header.scope;
    if (!scope || isTopLevelModuleScope(scope)) return '';
    const label = scopeLabel(scope);
    const parent = this.parents.get(node);
    return parent?.kind === 'group' && parent.label === label ? '' : label;
  }

  private entryTooltip(entry: PassEntry): vscode.MarkdownString {
    const header = entry.primary.header;
    const lines = [`**${header.passName}**`];
    const total = this.session.entries[this.session.entries.length - 1]?.order ?? 0;
    if (entry.order > 0) lines.push(`Pass ${entry.order} of ${total}`);
    if (header.options) lines.push(`Options: \`${header.options}\``);
    lines.push(`Scope: ${scopeLabel(header.scope) || TOP_LEVEL}`);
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

function groupDescription(group: GroupNode): string {
  const parts = [`${group.passCount} ${group.passCount === 1 ? 'pass' : 'passes'}`];
  if (group.opCount) parts.unshift(`${group.opCount} ops`);
  if (group.hiddenCount > 0) parts.push(`${group.hiddenCount} hidden`);
  return parts.join(' · ');
}

function groupTooltip(group: GroupNode): string {
  const what =
    group.role === 'phase'
      ? `Phase ${group.label}`
      : group.role === 'run'
        ? `Passes on ${group.opCount ?? 0} ops (${group.label}), run between two passes on the op above`
        : `Passes on ${group.label}`;
  const hidden =
    group.hiddenCount > 0 ? `, ${group.hiddenCount} unchanged or containers hidden` : '';
  return `${what}\n${group.passCount} ${group.passCount === 1 ? 'pass' : 'passes'}${hidden}`;
}

function spacerItem(): vscode.TreeItem {
  const item = new vscode.TreeItem('', vscode.TreeItemCollapsibleState.None);
  item.id = 'dump-spacer';
  return item;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Colours the dump's name in the header and dims unchanged passes and containers when shown. */
export class PassListDecorations implements vscode.FileDecorationProvider {
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme === HEADER_SCHEME) {
      return { color: new vscode.ThemeColor('mlirPassLens.dumpNameForeground') };
    }
    if (uri.scheme !== DIM_SCHEME) return undefined;
    return { color: new vscode.ThemeColor('list.deemphasizedForeground') };
  }
}
