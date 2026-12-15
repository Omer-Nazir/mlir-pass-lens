import * as vscode from 'vscode';
import { saveState } from '../../core/nav/savedState';
import { isRecord } from '../../core/typeGuards';
import type { NavView } from './navView';

/** What it takes to make a navigation view again after the window reloads. */
export interface SavedView {
  /** The document the view was made from, and the dump's first line in it. */
  source: string;
  startLine: number;
  label: string;
  /** Whether its walks follow memory. */
  memory: boolean;
  collapsed: boolean;
  /** Read by loadState, which checks it. */
  state: unknown;
}

const VIEWS_KEY = 'mlirPassLens.navigationViews';
const NUMBER_KEY = 'mlirPassLens.lastViewNumber';

/** The open navigation views, kept with the workspace by document URI. */
export class SavedViews {
  constructor(private readonly workspace: vscode.Memento) {}

  /**
   * A number no view of this workspace had before: VS Code remembers the
   * scroll position and folds of a URI, which must not reach another view.
   */
  nextNumber(): number {
    const last: unknown = this.workspace.get(NUMBER_KEY);
    const next = typeof last === 'number' ? last + 1 : 1;
    void this.workspace.update(NUMBER_KEY, next);
    return next;
  }

  get(uri: vscode.Uri): SavedView | undefined {
    const saved = this.all()[uri.toString()];
    return isSavedView(saved) ? saved : undefined;
  }

  save(view: NavView): void {
    const saved: SavedView = {
      source: view.source.uri.toString(),
      startLine: view.source.startLine,
      label: view.source.label,
      memory: view.graph.memory,
      collapsed: view.collapsed,
      state: saveState(view.graph, view.state),
    };
    void this.workspace.update(VIEWS_KEY, { ...this.all(), [view.uri.toString()]: saved });
  }

  /** Forgets the views whose URI isn't kept. */
  retain(keep: (uri: string) => boolean): void {
    const all = Object.entries(this.all());
    const kept = all.filter(([uri]) => keep(uri));
    if (kept.length < all.length) void this.workspace.update(VIEWS_KEY, Object.fromEntries(kept));
  }

  private all(): Record<string, unknown> {
    const stored: unknown = this.workspace.get(VIEWS_KEY);
    return isRecord(stored) ? stored : {};
  }
}

function isSavedView(value: unknown): value is SavedView {
  return (
    isRecord(value) &&
    typeof value['source'] === 'string' &&
    typeof value['startLine'] === 'number' &&
    typeof value['label'] === 'string' &&
    typeof value['memory'] === 'boolean' &&
    typeof value['collapsed'] === 'boolean'
  );
}
