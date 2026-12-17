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
import type { OpenSource, Session } from '../session';
import { sourceFolder } from '../sourceName';

export interface LogNode {
  kind: 'log';
  open: OpenSource;
}

/** The name of an open dump file or folder, above its passes. */
export interface HeaderNode {
  kind: 'header';
  open: OpenSource;
  /** Its rows, when several are open; the only one's are beside the header. */
  children: PassListElement[] | undefined;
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
  private readonly listing = new vscode.EventEmitter<void>();
  /** VS Code asked for the top rows, to show them. */
  readonly onDidList = this.listing.event;
  private roots: PassListElement[] = [];
  private readonly parents = new Map<PassListElement, PassListElement>();
  hiddenCount = 0;
  /** Filter terms; while non-empty, group ids live in their own namespace (see groupId). */
  filter: string[] = [];
  /** Bumped by Collapse All so every group gets a fresh, collapsed id. */
  private collapseEpoch = 0;
  /** Rows the user expanded or collapsed, by id: they stay so when opening another dump moves them below a header. */
  private readonly expansion = new Map<string, boolean>();

  /** The chosen mode; `auto` resolves per source. */
  mode: GroupingMode | 'auto' = 'auto';
  showUnchanged = false;

  constructor(private readonly session: Session) {}

  refresh(): void {
    this.hiddenCount = 0;
    this.roots = [];
    const several = this.session.sources.length > 1;
    for (const open of this.session.sources) {
      const tree = buildPassTree(open.entries, {
        mode: this.mode,
        showUnchanged: this.showUnchanged,
        phases: open.phases,
        filter: this.filter,
      });
      this.hiddenCount += tree.hiddenCount;
      const rows: PassListElement[] = [...tree.nodes];
      if (open.source.log.length > 0) rows.push({ kind: 'log', open });
      if (several) this.roots.push({ kind: 'header', open, children: rows });
      else
        this.roots.push({ kind: 'header', open, children: undefined }, { kind: 'spacer' }, ...rows);
    }
    this.parents.clear();
    const index = (nodes: readonly PassListElement[], parent?: PassListElement): void => {
      for (const node of nodes) {
        if (parent) this.parents.set(node, parent);
        index(this.childrenOf(node), node);
      }
    };
    index(this.roots);
    this.changed.fire(undefined);
  }

  collapseAll(): void {
    this.collapseEpoch++;
    this.expansion.clear();
    for (const { order } of this.session.sources) this.expansion.set(headerId(order), false);
    this.refresh();
  }

  /** The user expanded or collapsed a row. */
  expanded(element: PassListElement, expanded: boolean): void {
    // While filtering, everything is expanded, and what was before comes back after.
    if (this.filter.length > 0) return;
    const id = this.idOf(element);
    if (id !== undefined) this.expansion.set(id, expanded);
  }

  /** The open source a row belongs to. */
  sourceOf(element: PassListElement): OpenSource | undefined {
    if (element.kind === 'spacer') return undefined;
    if (element.kind === 'entry') return this.session.sourceOf(element.entry.primary);
    // A group always has something in it.
    if (element.kind === 'group') return this.sourceOf(element.children[0]!);
    return element.open;
  }

  headerOf(open: OpenSource): PassListElement | undefined {
    return this.roots.find((node) => node.kind === 'header' && node.open === open);
  }

  getParent(element: PassListElement): PassListElement | undefined {
    return this.parents.get(element);
  }

  /** Finds the visible node of the source's entry whose primary dump has this index. */
  findEntry(open: OpenSource, dumpIndex: number): PassListElement | undefined {
    const dump = open.source.dumps[dumpIndex];
    const search = (nodes: readonly PassListElement[]): PassListElement | undefined => {
      for (const node of nodes) {
        if (node.kind === 'entry' && node.entry.primary === dump) return node;
        const found = search(this.childrenOf(node));
        if (found) return found;
      }
      return undefined;
    };
    return search(this.roots);
  }

  private childrenOf(element: PassListElement): readonly PassListElement[] {
    return ('children' in element && element.children) || [];
  }

  /** A row's id, unique among all open sources and the same after a reload. */
  private idOf(element: PassListElement): string | undefined {
    const order = this.sourceOf(element)?.order;
    if (order === undefined) return undefined;
    if (element.kind === 'header') return headerId(order);
    if (element.kind === 'group') return `${order}/${element.id}`;
    if (element.kind === 'entry') return `${order}/entry:${element.entry.primary.index}`;
    return `${order}/${element.kind}`;
  }

  /**
   * The id and state of a row with others below it. Filtering uses separate
   * ids, all expanded so matches show, and clearing the filter brings back the
   * earlier state; Collapse All moves to fresh ids, as VS Code goes by its own
   * state for an id it knows.
   */
  private setExpansion(item: vscode.TreeItem, element: PassListElement, initial: boolean): void {
    const id = this.idOf(element) ?? '';
    const filtering = this.filter.length > 0;
    item.id = filtering ? `filter:${id}` : `${this.collapseEpoch}:${id}`;
    item.collapsibleState =
      filtering || (this.expansion.get(id) ?? initial)
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.Collapsed;
  }

  /** Groups start collapsed: big dumps have thousands of passes. */
  private groupItem(group: GroupNode): vscode.TreeItem {
    const item = new vscode.TreeItem(group.label);
    this.setExpansion(item, group, false);
    item.contextValue = 'passGroup';
    item.description = groupDescription(group);
    item.iconPath = groupIcon(group);
    item.tooltip = groupTooltip(group);
    return item;
  }

  effectiveMode(): GroupingMode {
    return resolveMode(this.mode, this.hasPhases());
  }

  /** Whether a phase profile applies to an open source. */
  hasPhases(): boolean {
    return this.session.sources.some((s) => s.phases);
  }

  getChildren(element?: PassListElement): PassListElement[] {
    if (!element) {
      this.listing.fire();
      return this.roots;
    }
    return [...this.childrenOf(element)];
  }

  getTreeItem(element: PassListElement): vscode.TreeItem {
    if (element.kind === 'header') return this.headerItem(element);
    if (element.kind === 'spacer') return spacerItem();
    if (element.kind === 'log') return this.logItem(element);
    if (element.kind === 'group') return this.groupItem(element);
    return this.entryItem(element);
  }

  /**
   * The dump's name with the icon theme's icon for it (picked by the URI's
   * name), size and pass count, after the folders that tell it from another
   * open one with the same name. Clicking it reveals the dump in the Explorer.
   */
  private headerItem(header: HeaderNode): vscode.TreeItem {
    const { open } = header;
    const { source } = open;
    const name = basename(source.path);
    const item = new vscode.TreeItem(name);
    if (header.children) this.setExpansion(item, header, true);
    else item.id = 'dump-header';
    item.iconPath = source.kind === 'file' ? vscode.ThemeIcon.File : vscode.ThemeIcon.Folder;
    item.resourceUri = vscode.Uri.from({ scheme: HEADER_SCHEME, path: `/${name}` });
    const passes = open.entries.filter((e) => e.order > 0 && !e.isContainer).length;
    const parts = [`${passes.toLocaleString('en-US')} ${passes === 1 ? 'pass' : 'passes'}`];
    if (source.byteSize !== undefined) parts.push(formatBytes(source.byteSize));
    const folder = sourceFolder(this.session, open);
    if (folder) parts.unshift(folder);
    item.description = parts.join(' · ');
    item.tooltip = source.path;
    // Reload and Close Dump are on the header only when the title bar can't tell which one is meant.
    item.contextValue = header.children ? 'dumpHeaderOfSeveral' : 'dumpHeader';
    item.command = {
      command: 'revealInExplorer',
      title: 'Reveal in Explorer',
      arguments: [vscode.Uri.file(source.path)],
    };
    return item;
  }

  private logItem(log: LogNode): vscode.TreeItem {
    const item = new vscode.TreeItem('Log', vscode.TreeItemCollapsibleState.None);
    item.id = this.idOf(log);
    item.iconPath = new vscode.ThemeIcon('output');
    item.tooltip = 'Diagnostics, timing report and other text that is not IR';
    item.command = {
      command: 'vscode.open',
      title: 'Open Log',
      arguments: [logUri(log.open)],
    };
    return item;
  }

  private entryItem(node: EntryNode): vscode.TreeItem {
    const { entry } = node;
    const item = new vscode.TreeItem(entryTitle(entry), vscode.TreeItemCollapsibleState.None);
    item.id = this.idOf(node);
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
    const open = this.session.sourceOf(entry.primary);
    const total = open?.entries[open.entries.length - 1]?.order ?? 0;
    if (entry.order > 0) lines.push(`Pass ${entry.order} of ${total}`);
    if (header.options) lines.push(`Options: \`${header.options}\``);
    lines.push(`Scope: ${scopeLabel(header.scope) || TOP_LEVEL}`);
    if (open) lines.push(`File: ${dumpFilePath(open.source, entry.primary)}`);
    if (entry.primary.numberPath) lines.push(`Number path: ${entry.primary.numberPath.join('_')}`);
    const phase = open?.phases?.byDump[entry.primary.index];
    if (phase) lines.push(`Phase: ${phase.phase} (${phaseReasonText(phase.reason)})`);
    if (entry.isContainer) lines.push('Container: repeats the changes of its nested passes');
    else if (entry.unchanged) lines.push('Unchanged');
    if (header.failed) lines.push('Failed');
    const md = new vscode.MarkdownString(lines.join('\n\n'));
    md.supportHtml = false;
    return md;
  }
}

function headerId(order: number): string {
  return `${order}/dump`;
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

/** Dims unchanged passes and containers when they are shown. */
export class PassListDecorations implements vscode.FileDecorationProvider {
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== DIM_SCHEME) return undefined;
    return { color: new vscode.ThemeColor('list.deemphasizedForeground') };
  }
}
