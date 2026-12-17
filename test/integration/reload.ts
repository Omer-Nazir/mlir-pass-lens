import * as assert from 'node:assert/strict';
import { appendFile, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { saveState } from '../../src/core/nav/savedState';
import type { ExtensionApi } from '../../src/extension';

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls until the condition holds; a failed wait names what was waited for. */
async function until(what: string, condition: () => boolean | Promise<boolean>): Promise<void> {
  for (let waited = 0; !(await condition()); waited += 20) {
    assert.ok(waited < 20_000, `timed out waiting until ${what}`);
    await settle(20);
  }
}

/** What the editors showed before the reload, to compare with after it. */
interface Before {
  tabs: string[][];
  dump: string;
  other: string;
  diff: string[];
  view: string;
  shown: string[];
  cursor: number;
}

/** Where the other dump's tab is. */
const OTHER_TAB = 5;

const RUN_KEY = 'run';
const BEFORE_KEY = 'before';

/**
 * A window reload keeps the extension's editors. This runs each time the
 * window opens: it opens the editors, checks they came back after a reload,
 * then changes one dump and checks after another reload that its old tabs
 * don't show the new one, and those of the other dump still show theirs. runReload.ts reads the result.
 */
export async function run(state: vscode.Memento): Promise<void> {
  const steps = [openEditors, checkEditors, checkChangedDump];
  const index = state.get(RUN_KEY, 0);
  let result = 'ok';
  try {
    await steps[index]!(state);
    if (index + 1 < steps.length) {
      await state.update(RUN_KEY, index + 1);
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
      return;
    }
  } catch (error) {
    result = `step ${index}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
  }
  await writeFile(process.env['RELOAD_RESULT']!, result);
  await vscode.commands.executeCommand('workbench.action.quit');
}

async function activated(): Promise<ExtensionApi> {
  const found = vscode.extensions.getExtension<ExtensionApi>('mlir-pass-lens.mlir-pass-lens');
  assert.ok(found, 'extension is installed');
  return found.activate();
}

const inWorkspace = (path: string) => join(vscode.workspace.workspaceFolders![0]!.uri.fsPath, path);
const dumpFile = () => inWorkspace('follow.mlir');
/** A second open dump, with the same name. */
const otherFile = () => inWorkspace('other/follow.mlir');
/** A third one, deleted before the window reloads. */
const goneFile = () => inWorkspace('gone.mlir');

const openPaths = (api: ExtensionApi) => api.session.sources.map((s) => s.source.path);

/** The tabs of each group, the active one marked. */
const tabs = () =>
  vscode.window.tabGroups.all.map((g) => g.tabs.map((t) => `${t.isActive ? '*' : ''}${t.label}`));

async function diffTexts(): Promise<string[]> {
  const input = vscode.window.tabGroups.all
    .flatMap((g) => g.tabs)
    .map((t) => t.input)
    .find((i) => i instanceof vscode.TabInputTextDiff);
  assert.ok(input, 'the diff is open');
  const sides = [input.original, input.modified].map((u) => vscode.workspace.openTextDocument(u));
  return (await Promise.all(sides)).map((d) => d.getText());
}

/** Focus and expansions of the active navigation view. */
function viewState(api: ExtensionApi): string {
  const view = api.navigation.activeView();
  assert.ok(view, 'a navigation view is active');
  return JSON.stringify([view.source.label, view.collapsed, saveState(view.graph, view.state)]);
}

/** The lines on screen in the active editor: folded ones aren't. */
function shownLines(): string[] {
  const editor = vscode.window.activeTextEditor!;
  return editor.visibleRanges.flatMap((r) =>
    editor.document.getText(new vscode.Range(r.start.line, 0, r.end.line + 1, 0)).split('\n'),
  );
}

const shows = (lines: string[], op: string) => lines.some((l) => l.includes(op));

/**
 * The graph in the second group as an SVG text, or nothing if it is not drawn yet
 * (saving then says so).
 */
async function graphSvg(): Promise<string> {
  const file = inWorkspace('graph.svg');
  const window = vscode.window as { showSaveDialog: typeof vscode.window.showSaveDialog };
  const { showSaveDialog } = window;
  window.showSaveDialog = async () => vscode.Uri.file(file);
  try {
    await rm(file, { force: true });
    await vscode.commands.executeCommand('workbench.action.focusSecondEditorGroup');
    await vscode.commands.executeCommand('mlirPassLens.saveGraphSvgLight');
    return await readFile(file, 'utf8').catch(() => '');
  } finally {
    window.showSaveDialog = showSaveDialog;
  }
}

async function openTab(group: 'First' | 'Second', index: number): Promise<void> {
  await vscode.commands.executeCommand(`workbench.action.focus${group}EditorGroup`);
  await vscode.commands.executeCommand('workbench.action.openEditorAtIndex', index);
  const tab = vscode.window.tabGroups.activeTabGroup.tabs[index]!;
  const { input } = tab;
  // A text tab is open when its editor is the active one; a tab behind others loads its text then.
  await until(
    `tab ${index} is open`,
    () =>
      tab.isActive &&
      (!(input instanceof vscode.TabInputText) ||
        (vscode.window.activeTextEditor?.document.uri.toString() === input.uri.toString() &&
          vscode.window.activeTextEditor.document.getText() !== '')),
  );
}

async function openEditors(state: vscode.Memento): Promise<void> {
  const api = await activated();
  const fixtures = join(__dirname, '../../../test/fixtures');
  await mkdir(join(otherFile(), '..'));
  for (const path of [dumpFile(), goneFile(), otherFile()]) {
    await copyFile(join(fixtures, 'single/follow.mlir'), path);
    await vscode.commands.executeCommand('mlirPassLens.openDumpFile', vscode.Uri.file(path));
  }
  assert.deepEqual(openPaths(api), [dumpFile(), goneFile(), otherFile()]);
  await rm(goneFile());
  const passItem = (pass: string, source = 0) => ({
    kind: 'entry',
    entry: api.session.sources[source]!.entries.find((e) => e.primary.header.passArg === pass)!,
    dimmed: false,
  });
  // A dump, a diff, and a view of the dump.
  await vscode.commands.executeCommand('mlirPassLens.openPass', passItem('cse'));
  await vscode.commands.executeCommand('workbench.action.keepEditor');
  const { document: dump } = vscode.window.activeTextEditor!;
  await vscode.commands.executeCommand('mlirPassLens.diffWithPrevious', passItem('canonicalize'));
  await vscode.commands.executeCommand('workbench.action.keepEditor');
  const diff = await diffTexts();
  // A pass of the other dump: the tab ends up last, as the next ones open before it.
  await vscode.commands.executeCommand('mlirPassLens.openPass', passItem('fold', 2));
  await vscode.commands.executeCommand('workbench.action.keepEditor');
  const other = vscode.window.activeTextEditor!.document.getText();
  const mulf = dump
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('arith.mulf'));
  await navigate(dump.uri, mulf);
  // A view of a plain file, expanded further and collapsed, with its graph beside.
  await navigate(vscode.Uri.file(join(fixtures, 'nav/chain.mlir')), 4); // %1
  const view = vscode.window.activeTextEditor!;
  const subf = view.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('arith.subf'));
  view.selection = new vscode.Selection(subf, 3, subf, 3);
  await vscode.commands.executeCommand('mlirPassLens.expandConsumers');
  await vscode.commands.executeCommand('mlirPassLens.collapseIr');
  await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
  // The window is kept with its graph only once the page has loaded: wait for a drawing.
  await until(
    'the graph is drawn and the view folds',
    async () =>
      shows(shownLines(), 'arith.negf') &&
      !shows(shownLines(), '%unused') &&
      (await graphSvg()).includes('arith.negf'),
  );
  await vscode.commands.executeCommand('workbench.action.focusFirstEditorGroup');
  const shown = shownLines();
  assert.ok(shows(shown, 'arith.negf') && !shows(shown, '%unused'), shown.join('\n'));
  const before: Before = {
    tabs: tabs(),
    dump: dump.getText(),
    other,
    diff,
    view: viewState(api),
    shown,
    cursor: view.selection.active.line,
  };
  assert.equal(before.tabs.flat().length, 7, JSON.stringify(before.tabs));
  await state.update(BEFORE_KEY, before);
}

async function navigate(uri: vscode.Uri, line: number): Promise<void> {
  const editor = await vscode.window.showTextDocument(uri, { preview: false });
  editor.selection = new vscode.Selection(line, 3, line, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await until(
    'the view opens',
    () => vscode.window.activeTextEditor?.document.uri.scheme === 'mlir-pass-lens-nav',
  );
}

async function checkEditors(state: vscode.Memento): Promise<void> {
  const before = state.get<Before>(BEFORE_KEY)!;
  const api = await activated();
  await until(
    'the editors are restored',
    () =>
      !api.session.restoring &&
      JSON.stringify(tabs()) === JSON.stringify(before.tabs) &&
      api.navigation.activeView() !== undefined &&
      viewState(api) === before.view &&
      JSON.stringify(shownLines()) === JSON.stringify(before.shown),
  );
  assert.deepEqual(tabs(), before.tabs);
  assert.deepEqual(openPaths(api), [dumpFile(), otherFile()], 'the dumps still on disk');
  assert.deepEqual(await diffTexts(), before.diff);
  // The view in front: its focus, expansions and folds.
  assert.equal(viewState(api), before.view);
  assert.deepEqual(shownLines(), before.shown);
  assert.equal(vscode.window.activeTextEditor?.selection.active.line, before.cursor, 'cursor');
  // Its graph is drawn again.
  await until('the graph is drawn', async () => (await graphSvg()).includes('arith.negf'));
  assert.ok((await graphSvg()).includes('arith.negf'), 'the graph shows the view');
  // The view still works, its folds too.
  await vscode.commands.executeCommand('workbench.action.focusFirstEditorGroup');
  await vscode.commands.executeCommand('mlirPassLens.resetView');
  await until('the view folds', () => !shows(shownLines(), 'arith.negf'));
  assert.ok(!shows(shownLines(), 'arith.negf'), 'Reset View folds what was expanded');
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until(
    'the folds are back',
    () => JSON.stringify(shownLines()) === JSON.stringify(before.shown),
  );
  assert.deepEqual(shownLines(), before.shown);
  // Tabs behind others come back when they are shown: the dump, and the view of it.
  await openTab('First', 0);
  assert.equal(vscode.window.activeTextEditor?.document.getText(), before.dump);
  await openTab('First', 1);
  assert.equal(api.navigation.activeView()?.source.label, 'cse');
  assert.equal(api.navigation.activeView()?.state.focus?.value?.name, '%1');
  await openTab('First', OTHER_TAB);
  assert.equal(vscode.window.activeTextEditor?.document.getText(), before.other);
  await openTab('First', 1);
  await appendFile(
    dumpFile(),
    '// -----// IR Dump After Inline (inline) //----- //\nfunc.func @g() {\n  return\n}\n',
  );
}

/** The dump file has other dumps now: the old one's tabs say so instead of showing a new one. */
async function checkChangedDump(state: vscode.Memento): Promise<void> {
  const api = await activated();
  await until(
    'the dumps are restored',
    () =>
      !api.session.restoring &&
      (api.session.sources[0]?.entries.some((e) => e.primary.header.passArg === 'inline') ??
        false) &&
      /no longer loaded/.test(vscode.window.activeTextEditor?.document.getText() ?? ''),
  );
  assert.ok(api.session.sources[0]!.entries.some((e) => e.primary.header.passArg === 'inline'));
  assert.deepEqual(tabs().flat().length, state.get<Before>(BEFORE_KEY)!.tabs.flat().length);
  assert.match(vscode.window.activeTextEditor!.document.getText(), /no longer loaded/);
  await openTab('First', 0);
  assert.match(vscode.window.activeTextEditor!.document.getText(), /no longer loaded/);
  // Neither the other dump nor a view of another file is affected.
  await openTab('First', OTHER_TAB);
  assert.equal(
    vscode.window.activeTextEditor!.document.getText(),
    state.get<Before>(BEFORE_KEY)!.other,
  );
  await openTab('First', 3);
  assert.equal(api.navigation.activeView()?.state.focus?.value?.name, '%1');
}
