import { basename } from 'node:path';
import * as vscode from 'vscode';
import { fileDumps } from '../../core/dump/dumpRange';
import { fingerprintText } from '../../core/dump/fingerprint';
import { isTopLevelModuleScope } from '../../core/dump/header';
import { nodeLabel } from '../../core/nav/dataflow';
import { type FocusMatch, matchFocus } from '../../core/nav/matchFocus';
import { shownLevels } from '../../core/nav/shownLevels';
import { neighbourPass, type PassStep } from '../../core/passes/neighbourPass';
import { GraphCache } from '../../core/ssa/graphCache';
import { dumpOfUri, DUMP_SCHEME, dumpText, dumpUri, entryTitle } from '../dumpDocuments';
import type { GraphPanels } from '../graph/graphPanels';
import type { Session } from '../session';
import { readSetting } from '../settings';
import type { Navigation } from './navigation';
import type { NavSource, NavView } from './navView';

/** How long the note saying where the focus came from stays in the status bar. */
const NOTE_MS = 8000;

/**
 * `: 8 ops at this location`, or `: 4 of 10 ops` when the pass left the others
 * alone. A location a pass made of several counts as each of them.
 */
function foundHow({ by, coFocus, atLocation }: FocusMatch): string {
  if (by === 'position') return ' by op name and position';
  const at = by === 'fused' ? 'fused location' : 'location';
  if (coFocus.size === 0) return ` by ${at}`;
  const count =
    coFocus.size === atLocation ? `${coFocus.size}` : `${coFocus.size} of ${atLocation}`;
  return `: ${count} ops at this ${at}`;
}

/**
 * Next Pass / Previous Pass: the focus of the active navigation view, or of
 * the active graph's, followed into the neighbouring dump of the same op (or one holding it, or held by
 * it), in a view that takes its place.
 */
export class FollowPass implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[];
  /** Views a step has left, or is leaving: a second click meanwhile makes no second view. */
  private readonly left = new WeakSet<NavView>();

  constructor(
    private readonly navigation: Navigation,
    private readonly session: Session,
    private readonly graphs: GraphPanels,
  ) {
    this.disposables = [
      vscode.commands.registerCommand('mlirPassLens.nextPass', () => this.step(1)),
      vscode.commands.registerCommand('mlirPassLens.previousPass', () => this.step(-1)),
    ];
  }

  private async step(direction: 1 | -1): Promise<void> {
    const graph = this.graphs.activePanel();
    const view = graph?.view ?? this.navigation.activeView();
    if (!view) return;
    const target = await this.neighbour(view, direction);
    if (!target) {
      const which = direction > 0 ? 'later' : 'earlier';
      void vscode.window.showInformationMessage(`No ${which} pass changed this IR.`);
      return;
    }
    const cache = new GraphCache(target.text, { memory: view.graph.memory });
    const focus = view.state.focus;
    const match = focus && matchFocus(view.graph, focus, cache.graph, view.state.coFocus);
    if (focus && !match) {
      const name = focus.value?.name ?? nodeLabel(view.graph, focus.node);
      const open = 'Open Without Focus';
      const choice = await vscode.window.showInformationMessage(
        `${target.source.label} has no op matching ${name}.`,
        open,
      );
      if (choice !== open) return;
    }
    if (this.left.has(view)) return;
    this.left.add(view);
    try {
      await this.navigation.openFollowed(
        view,
        target.source,
        cache,
        match,
        shownLevels(view.graph, view.state),
      );
    } catch (error) {
      this.left.delete(view);
      throw error;
    }
    // The keyboard goes back to the graph, for the next step.
    graph?.reveal(true);
    if (match) {
      vscode.window.setStatusBarMessage(
        `Focus followed from ${view.source.label}${foundHow(match)}`,
        NOTE_MS,
      );
    }
  }

  /** The neighbouring dump's text and where it comes from; undefined at either end. */
  private async neighbour(
    view: NavView,
    direction: 1 | -1,
  ): Promise<{ source: NavSource; text: string } | undefined> {
    const { uri } = view.source;
    if (uri.scheme === DUMP_SCHEME) {
      // A dump opened from the pass list: the list's entries, as it skips them.
      const found = dumpOfUri(this.session, uri);
      if (!found) return undefined;
      const { open, dump } = found;
      const { entries } = open;
      const from = entries.findIndex(
        (e) => e.primary === dump || e.after === dump || e.before === dump,
      );
      if (from < 0) return undefined;
      const showUnchanged = readSetting('showUnchangedPasses', false);
      const stepAt = (i: number): PassStep => {
        const e = entries[i]!;
        return {
          scopePath: e.primary.scopePath,
          skip: e.isContainer || (e.unchanged && !showUnchanged),
        };
      };
      const index = neighbourPass(entries.length, stepAt, from, direction);
      const entry = index === undefined ? undefined : entries[index];
      if (!entry) return undefined;
      const text = await dumpText(open, entry.primary, {});
      if (text === undefined) return undefined;
      const source = {
        uri: dumpUri(open, entry.primary),
        startLine: 0,
        label: entryTitle(entry),
      };
      return { source, text };
    }
    // A file of dumps: the dumps between its headers, skipping those identical to this one.
    const doc = await vscode.workspace.openTextDocument(uri);
    const lines = doc.getText().split(/\r?\n/);
    const dumps = fileDumps(lines);
    const from = dumps.findIndex((d) => d.start === view.source.startLine);
    if (from < 0) return undefined;
    const body = (i: number) => lines.slice(dumps[i]!.start, dumps[i]!.end + 1).join('\n');
    const here = fingerprintText(body(from));
    const stepAt = (i: number): PassStep => {
      const scope = dumps[i]!.header?.scope;
      return {
        scopePath: scope && !isTopLevelModuleScope(scope) ? [scope] : [],
        // Hashed only for a dump the walk reaches; a large file has thousands.
        get skip() {
          return fingerprintText(body(i)) === here;
        },
      };
    };
    const index = neighbourPass(dumps.length, stepAt, from, direction);
    const next = index === undefined ? undefined : dumps[index];
    if (!next || index === undefined) return undefined;
    const label = next.header?.passArg || basename(uri.path);
    return { source: { uri, startLine: next.start, label }, text: body(index) };
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
