import * as assert from 'node:assert/strict';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import * as vscode from 'vscode';
import { graphModel } from '../../src/core/graph/graphModel';
import { nodeKey } from '../../src/core/nav/dataflow';
import { gapFolded } from '../../src/core/nav/foldState';
import { visibleNodes } from '../../src/core/nav/navState';
import { sourceAt } from '../../src/core/nav/render';
import type { ExtensionApi } from '../../src/extension';
import {
  canGroupNodes,
  groupCommand,
  groupNodes,
  setGroupOpen,
} from '../../src/ui/nav/groupCommands';
import { RecentDumps } from '../../src/ui/recentDumps';
import { type OpenSource, Session } from '../../src/ui/session';
import type { PassListElement } from '../../src/ui/passList/passListProvider';

const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

/** The words shown on screen in the active editor (folded lines are not visible). */
function shownLines(): string[] {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return [];
  return editor.visibleRanges.flatMap((r) => {
    const lines: string[] = [];
    for (let i = r.start.line; i <= r.end.line; i++)
      lines.push(editor.document.lineAt(i).text.trim());
    return lines.filter(Boolean);
  });
}

const shows = (prefix: string) => shownLines().some((l) => l.startsWith(prefix));
const sameLines = (lines: string[]) => JSON.stringify(shownLines()) === JSON.stringify(lines);
const inNavView = () =>
  vscode.window.activeTextEditor?.document.uri.scheme === 'mlir-pass-lens-nav';
/** A short view has all its lines on screen unless some are folded. */
const somethingFolded = () => {
  const editor = vscode.window.activeTextEditor;
  const lines = editor?.document
    .getText()
    .split('\n')
    .filter((l) => l.trim());
  return lines !== undefined && shownLines().length < lines.length;
};
const allTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs);
const noEditors = () => allTabs().length === 0;
const hasGraphTab = () => allTabs().some((t) => t.input instanceof vscode.TabInputWebview);

/**
 * Graph undo, until it has taken effect. It acts only once the graph panel is
 * the active one, and a graph takes the keyboard back from its view a moment
 * after a change; an undo sent before that does nothing, so it is sent again.
 */
async function undoInGraph(what: string, condition: () => boolean): Promise<void> {
  await until(what, async () => {
    if (condition()) return true;
    await vscode.commands.executeCommand('mlirPassLens.graphUndo');
    return condition();
  });
}

/**
 * The integration test: load a fixture, open a diff, open a
 * navigation view (and run one action and its undo).
 */
export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<ExtensionApi>('mlir-pass-lens.mlir-pass-lens');
  assert.ok(extension, 'extension is installed');
  const api = await extension.activate();
  const fixtures = join(extension.extensionPath, 'test/fixtures');

  // Load a single-file dump with Before/After pairs.
  await vscode.commands.executeCommand(
    'mlirPassLens.openDumpFile',
    vscode.Uri.file(join(fixtures, 'single/before-after.mlir')),
  );
  const entries = api.session.sources[0]!.entries;
  assert.deepEqual(
    entries.map((e) => `#${e.order} ${e.primary.header.passArg}`),
    ['#0 input', '#1 canonicalize', '#2 cse', '#3 canonicalize'],
  );

  // Diff Before / After of the last pass.
  const paired = entries.find((e) => e.order === 3)!;
  await vscode.commands.executeCommand('mlirPassLens.diffBeforeAfter', {
    kind: 'entry',
    entry: paired,
    dimmed: false,
  });
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  assert.ok(tab?.input instanceof vscode.TabInputTextDiff, 'a diff editor is open');
  assert.equal(tab.label, 'canonicalize Before ↔ After (func.func @main)');
  const before = await vscode.workspace.openTextDocument(tab.input.original);
  const after = await vscode.workspace.openTextDocument(tab.input.modified);
  assert.ok(!before.getText().includes('arith.constant'));
  assert.ok(after.getText().includes('%c0 = arith.constant 0 : index'));

  // Save Pass As writes the pass's After dump; the dialogs are stubbed.
  const saved = join(tmpdir(), `mlir-pass-lens-saved-${process.pid}.mlir`);
  const window = vscode.window as {
    -readonly [K in keyof typeof vscode.window]: (typeof vscode.window)[K];
  };
  const { showSaveDialog, showInformationMessage } = window;
  window.showSaveDialog = async () => vscode.Uri.file(saved);
  window.showInformationMessage = async () => undefined;
  try {
    await vscode.commands.executeCommand('mlirPassLens.savePass', {
      kind: 'entry',
      entry: paired,
      dimmed: false,
    });
    assert.equal(await readFile(saved, 'utf8'), after.getText());
  } finally {
    window.showSaveDialog = showSaveDialog;
    window.showInformationMessage = showInformationMessage;
    await rm(saved, { force: true });
  }

  // Navigate Value on %1 in a plain .mlir file.
  const source = await vscode.workspace.openTextDocument(join(fixtures, 'nav/chain.mlir'));
  const editor = await vscode.window.showTextDocument(source);
  editor.selection = new vscode.Selection(4, 3, 4, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await until(
    'the view opens with all IR',
    () =>
      inNavView() &&
      vscode.window.tabGroups.activeTabGroup.activeTab?.label === '%1 · chain.mlir' &&
      shows('%unused'),
  );
  const view = vscode.window.activeTextEditor!;
  assert.equal(view.document.uri.scheme, 'mlir-pass-lens-nav');
  assert.equal(vscode.window.tabGroups.activeTabGroup.activeTab?.label, '%1 · chain.mlir');
  // Gap lines aren't tinted as folded regions.
  assert.equal(view.document.languageId, 'mlir');
  assert.equal(
    vscode.workspace.getConfiguration('editor', view.document).get('foldingHighlight'),
    false,
  );
  // A new view shows all IR; Collapse IR folds what the view doesn't show into gaps.
  assert.ok(
    shownLines().some((l) => l.startsWith('%unused')),
    'all IR shown at first',
  );
  await vscode.commands.executeCommand('mlirPassLens.collapseIr');
  await until('the unrelated op folds', () => shows('%0 = arith.addf') && !shows('%unused'));
  const initial = shownLines();
  assert.ok(
    initial.some((l) => l.startsWith('%0 = arith.addf')),
    'producer shown',
  );
  assert.ok(!initial.some((l) => l.startsWith('%unused')), 'unrelated op folded away');

  // The action menu shows on a result name only, not on the rest of the op.
  const addLine = view.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('%0 = arith.addf'));
  const hoverText = async (character: number, line = addLine) => {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      view.document.uri,
      new vscode.Position(line, character),
    );
    return hovers
      .flatMap((h) => h.contents)
      .map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
      .join('\n');
  };
  const menu = await hoverText(3); // on %0
  assert.ok(menu.includes('▲ Expand') && menu.includes('Hide'), menu);
  assert.equal(await hoverText(view.document.lineAt(addLine).text.indexOf('arith')), '');

  assert.ok(menu.includes('Reached:'), menu);

  // Clicks a hover link as VS Code does: its arguments, percent-encoded
  // once, are decoded twice, so they must not change when decoded again.
  const click = async (markdown: string, title: string) => {
    const start = markdown.indexOf(`[${title}](command:`);
    assert.ok(start >= 0, `${title} in ${markdown}`);
    const from = start + title.length + 11;
    const target = markdown.slice(from, markdown.indexOf(')', from));
    const [command = '', query = ''] = target.split('?');
    const args = decodeURIComponent(decodeURIComponent(query));
    assert.equal(decodeURIComponent(args), args, 'link arguments survive decoding');
    await vscode.commands.executeCommand(command, JSON.parse(args));
  };

  // After Expand from the hover, the next hover offers Collapse.
  await click(menu, '▲ Expand');
  await until('Collapse is offered', async () => (await hoverText(3)).includes('▲ Collapse'));
  assert.ok((await hoverText(3)).includes('▲ Collapse'));
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('Expand is offered', async () => (await hoverText(3)).includes('▲ Expand'));

  // Hide sends the op to a gap; undo brings it back.
  await click(await hoverText(3), 'Hide');
  await until('the op folds away', () => !shows('%0 = arith.addf'));
  assert.ok(!shownLines().some((l) => l.startsWith('%0 = arith.addf')), 'hidden op folded away');
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('the op is back', () => sameLines(initial));
  assert.deepEqual(shownLines(), initial);

  // A value outside the view offers Focus and Trace only.
  const unusedLine = view.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('%unused = arith.constant'));
  const outside = await hoverText(3, unusedLine);
  assert.ok(outside.includes('Focus') && outside.includes('Trace'), outside);
  assert.ok(!outside.includes('Expand') && !outside.includes('Hide'), outside);
  await click(outside, 'Focus');
  await until('the new focus shows', () => shows('%unused = arith.constant'));
  assert.ok(
    shownLines().some((l) => l.startsWith('%unused = arith.constant')),
    'new focus shown',
  );
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('the old focus is back', () => sameLines(initial));
  assert.deepEqual(shownLines(), initial);

  // Collapse IR folds a gap opened by hand again.
  await vscode.commands.executeCommand('editor.unfold', { selectionLines: [unusedLine] });
  await until('the gap opens', () => shows('%unused'));
  assert.ok(
    shownLines().some((l) => l.startsWith('%unused')),
    'gap opened by hand',
  );
  await vscode.commands.executeCommand('mlirPassLens.collapseIr');
  await until('the gap folds', () => sameLines(initial));
  assert.deepEqual(shownLines(), initial);
  // Show All IR unfolds every gap; Collapse IR folds them again.
  await vscode.commands.executeCommand('mlirPassLens.showAllIr');
  await until('all IR shows', () => shows('%unused'));
  assert.ok(
    shownLines().some((l) => l.startsWith('%unused')),
    'all IR shown again',
  );
  await vscode.commands.executeCommand('mlirPassLens.collapseIr');
  await until('the gaps fold', () => sameLines(initial));
  assert.deepEqual(shownLines(), initial);

  // Focus Here on %3, then undo.
  const line = view.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('%3 = arith.negf'));
  view.selection = new vscode.Selection(line, 3, line, 3);
  await vscode.commands.executeCommand('mlirPassLens.focusHere');
  await until('the consumer shows', () => shows('memref.store'));
  assert.ok(
    shownLines().some((l) => l.startsWith('memref.store')),
    'consumer of %3 shown',
  );
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('the old focus is back', () => sameLines(initial));
  assert.deepEqual(shownLines(), initial);

  // Unfold the gap around %unused by hand, then fold it again: the lines on screen tell which.
  const lines = view.document.getText().split('\n');
  const onScreen = (l: number) =>
    view.visibleRanges.some((r) => r.start.line <= l && l <= r.end.line);
  let start = lines.findIndex((l) => l.includes('%unused'));
  let end = start;
  while (start > 0 && !onScreen(start - 1)) start--;
  while (end < lines.length - 1 && !onScreen(end + 1)) end++;
  const gap = { line: start - 1, end };
  const folded = () =>
    gapFolded(
      gap,
      view.visibleRanges.map((r) => ({ start: r.start.line, end: r.end.line })),
      view.document.lineCount - 1,
    );
  assert.equal(folded(), true, 'gap starts folded');
  view.selection = new vscode.Selection(gap.line, 0, gap.line, 0);
  await vscode.commands.executeCommand('editor.unfold');
  await until('the gap opens', () => !folded());
  assert.equal(folded(), false, 'unfolded gap seen open');
  await vscode.commands.executeCommand('editor.fold');
  await until('the gap folds', () => folded() === true);
  assert.equal(folded(), true, 'refolded gap seen folded');

  // To another tab and back: the view comes back with its folds as they were.
  await vscode.window.showTextDocument(source, { preview: false });
  await until('the dump is active', () => !inNavView());
  await vscode.window.showTextDocument(view.document, { preview: false });
  await until('the view is back with its folds', () => inNavView() && sameLines(initial));
  assert.notEqual(vscode.window.activeTextEditor, view, 'a new editor for the view');
  assert.deepEqual(shownLines(), initial);

  // View as Graph opens one graph beside the view, which keeps the keyboard; it closes with the view.
  const graphTabs = () =>
    vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter(
        (t) =>
          t.input instanceof vscode.TabInputWebview &&
          t.input.viewType.endsWith('mlirPassLens.graph'),
      );
  await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
  await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
  await until(
    'the graph opens',
    () => graphTabs().length === 1 && vscode.window.activeTextEditor?.document === view.document,
  );
  assert.deepEqual(
    graphTabs().map((t) => t.label),
    ['Graph · %1 · chain.mlir'],
  );
  assert.equal(vscode.window.activeTextEditor?.document, view.document);
  // A click on a node puts the view's cursor on its line.
  const navView = api.navigation.activeView()!;
  const producer = graphModel(navView.graph, navView.state).nodes.find((n) =>
    n.label.startsWith('%0 = arith.addf'),
  )!;
  await api.navigation.revealNode(navView, producer.id);
  const cursorLine = vscode.window.activeTextEditor!.selection.active.line;
  assert.ok(view.document.lineAt(cursorLine).text.includes('%0 = arith.addf'));
  // Hide from the graph's node menu, then Ctrl+Z in the graph: the node comes back.
  const nodeIds = () => graphModel(navView.graph, navView.state).nodes.map((n) => n.id);
  await api.navigation.nodeCommand(navView, producer.id, { kind: 'hide' });
  assert.ok(!nodeIds().includes(producer.id), 'hidden from the graph');
  await vscode.commands.executeCommand('workbench.action.focusRightGroup');
  await vscode.commands.executeCommand('mlirPassLens.graphUndo');
  assert.ok(nodeIds().includes(producer.id), 'back after undo in the graph');
  // Save as SVG writes the whole graph with the theme's colours resolved; the dialog is stubbed.
  const svgFile = join(tmpdir(), `mlir-pass-lens-graph-${process.pid}.svg`);
  const pngFile = join(tmpdir(), `mlir-pass-lens-graph-${process.pid}.png`);
  let offered: vscode.SaveDialogOptions | undefined;
  window.showSaveDialog = async (options) => {
    offered = options;
    return vscode.Uri.file(svgFile);
  };
  const { showErrorMessage: showExportError } = window;
  const exportErrors: string[] = [];
  window.showErrorMessage = async (message: string) => {
    exportErrors.push(message);
    return undefined;
  };
  const savedSvg = async (background: string) => {
    await vscode.commands.executeCommand(`mlirPassLens.saveGraphSvg${background}`);
    return readFile(svgFile, 'utf8');
  };
  try {
    await vscode.commands.executeCommand('workbench.action.focusRightGroup');
    const exported = await savedSvg('Dark');
    assert.ok(exported.startsWith('<?xml') && exported.includes('<svg'), exported.slice(0, 80));
    assert.ok(exported.includes('%0 = arith.addf'), 'node labels exported');
    assert.ok(!exported.includes('var(--'), 'theme colours resolved');
    assert.equal(basename(offered!.defaultUri!.path), '1-chain.svg');
    // Each background: the whole picture's rectangle, or none for transparent.
    const backdrop = (svg: string) =>
      /<rect width="100%" height="100%" fill="([^"]*)"/.exec(svg)?.[1]?.toLowerCase();
    const light = await savedSvg('Light');
    assert.equal(backdrop(light), '#ffffff');
    assert.ok(/^#[0-3]/.test(backdrop(exported) ?? ''), `dark: ${backdrop(exported)}`);
    const clear = await savedSvg('Transparent');
    assert.equal(backdrop(clear), undefined);
    assert.equal(await savedSvg('Dark'), exported, 'the drawing has its own colours back');
    // Save as PNG: the same drawing as an image, twice the SVG's size.
    window.showSaveDialog = async (options) => {
      offered = options;
      return vscode.Uri.file(pngFile);
    };
    await vscode.commands.executeCommand('mlirPassLens.saveGraphPngDark');
    const png = await readFile(pngFile);
    assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47], 'a PNG file');
    const svgWidth = Number(/width="(\d+)"/.exec(exported)?.[1]);
    assert.equal(png.readUInt32BE(16), 2 * svgWidth, 'twice the SVG width');
    assert.equal(basename(offered!.defaultUri!.path), '1-chain.png');
    // Copy as PNG: an image takes the place of the text on the clipboard.
    await vscode.env.clipboard.writeText('before');
    await vscode.commands.executeCommand('mlirPassLens.copyGraphPngLight');
    assert.deepEqual(exportErrors, []);
    assert.equal(await vscode.env.clipboard.readText(), '', 'the clipboard holds no text');
  } finally {
    window.showSaveDialog = showSaveDialog;
    window.showErrorMessage = showExportError;
    await rm(svgFile, { force: true });
    await rm(pngFile, { force: true });
  }
  const viewTab = vscode.window.tabGroups.all
    .flatMap((g) => g.tabs)
    .find(
      (t) =>
        t.input instanceof vscode.TabInputText &&
        t.input.uri.toString() === view.document.uri.toString(),
    );
  await vscode.window.tabGroups.close(viewTab!);
  await until('the graph closes', () => graphTabs().length === 0);
  assert.equal(graphTabs().length, 0, 'the graph closed with its view');

  // A graph over the node limit is not drawn: Save as SVG says so at once.
  const chainFile = join(tmpdir(), `mlir-pass-lens-chain-${process.pid}.mlir`);
  const chainOps = Array.from(
    { length: 1200 },
    (_, i) => `  %v${i + 1} = arith.negf ${i === 0 ? '%a' : `%v${i}`} : f32`,
  );
  await writeFile(
    chainFile,
    ['func.func @f(%a: f32) -> f32 {', ...chainOps, '  return %v1200 : f32', '}'].join('\n'),
  );
  const { showErrorMessage } = window;
  const errors: string[] = [];
  window.showErrorMessage = async (message: string) => {
    errors.push(message);
    return undefined;
  };
  try {
    const chainEditor = await vscode.window.showTextDocument(vscode.Uri.file(chainFile));
    chainEditor.selection = new vscode.Selection(1200, 3, 1200, 3);
    await vscode.commands.executeCommand('mlirPassLens.navigateValue');
    const chainView = vscode.window.activeTextEditor!;
    const at = chainView.selection.active;
    await vscode.commands.executeCommand('mlirPassLens.expandLevels', {
      view: Number(chainView.document.uri.path.split('/')[1]),
      line: at.line,
      character: at.character,
      way: 'producers',
      levels: 'all',
    });
    await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
    await vscode.commands.executeCommand('workbench.action.focusRightGroup');
    const started = Date.now();
    await vscode.commands.executeCommand('mlirPassLens.saveGraphSvgLight');
    assert.deepEqual(errors, ['Save as SVG failed: the graph has not been drawn.']);
    assert.ok(Date.now() - started < 5000, 'answered without waiting for a drawing');
    await vscode.window.tabGroups.close(
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .filter((t) => t.input instanceof vscode.TabInputText),
    );
    await until('the graph closes', () => graphTabs().length === 0);
    assert.equal(graphTabs().length, 0, 'the graph closed with its view');
  } finally {
    window.showErrorMessage = showErrorMessage;
    await rm(chainFile, { force: true });
  }

  // The op name of a region op offers Open region: its body shows; undo hides it again.
  const regionFile = join(tmpdir(), `mlir-pass-lens-region-${process.pid}.mlir`);
  await writeFile(
    regionFile,
    [
      'func.func @g(%a: f32, %b: f32) -> f32 {',
      '  %x = arith.negf %a : f32',
      '  %y = linalg.generic ins(%x : f32) outs(%b : f32) {',
      '  ^bb0(%in: f32, %out: f32):',
      '    %s = arith.addf %in, %out : f32',
      '    linalg.yield %s : f32',
      '  } -> f32',
      '  return %y : f32',
      '}',
    ].join('\n'),
  );
  try {
    const regionEditor = await vscode.window.showTextDocument(vscode.Uri.file(regionFile));
    regionEditor.selection = new vscode.Selection(1, 3, 1, 3); // %x
    await vscode.commands.executeCommand('mlirPassLens.navigateValue');
    await vscode.commands.executeCommand('mlirPassLens.collapseIr');
    await until(
      'the view opens with the body closed',
      () => inNavView() && somethingFolded() && shows('%x = arith.negf'),
    );
    const regionView = vscode.window.activeTextEditor!;
    const closed = shownLines();
    assert.ok(!closed.some((l) => l.startsWith('%s = arith.addf')), 'body starts closed');
    const genericLine = regionView.document
      .getText()
      .split('\n')
      .findIndex((l) => l.includes('linalg.generic'));
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      regionView.document.uri,
      new vscode.Position(
        genericLine,
        regionView.document.lineAt(genericLine).text.indexOf('linalg.generic') + 2,
      ),
    );
    const offer = hovers
      .flatMap((h) => h.contents)
      .map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
      .join('\n');
    await click(offer, 'Open region (2 ops)');
    await until('the body shows', () => shows('%s = arith.addf'));
    assert.ok(
      shownLines().some((l) => l.startsWith('%s = arith.addf')),
      'body shown once opened',
    );
    // From a graph's menus: each opens or closes all regions as one change.
    const regionNav = api.navigation.activeView()!;
    const openCount = () => regionNav.state.opened.size;
    await api.navigation.viewCommand(regionNav, 'showWholeGraph');
    assert.equal(openCount(), 2, 'the function, and the body already open');
    const functionId = graphModel(regionNav.graph, regionNav.state).nodes.find((n) =>
      n.label.startsWith('func.func'),
    )!.id;
    await api.navigation.nodeCommand(regionNav, functionId, { kind: 'collapseSubRegions' });
    assert.equal(openCount(), 1, 'only the function');
    await api.navigation.viewCommand(regionNav, 'collapseAllRegions');
    assert.equal(openCount(), 0);
    await api.navigation.nodeCommand(regionNav, functionId, { kind: 'expandAllSubRegions' });
    assert.equal(openCount(), 2);
    for (const before of [0, 1, 2]) {
      await api.navigation.stepHistory(regionNav, 'undo');
      assert.equal(openCount(), before, 'one undo each');
    }
    await api.navigation.stepHistory(regionNav, 'undo'); // Show Whole Graph

    // Region argument labels are inlay hints; Ctrl+click on one goes to its operand.
    const regionDoc = regionView.document;
    const hints = await vscode.commands.executeCommand<vscode.InlayHint[]>(
      'vscode.executeInlayHintProvider',
      regionDoc.uri,
      new vscode.Range(0, 0, regionDoc.lineCount, 0),
    );
    const parts = hints.flatMap((h) => (typeof h.label === 'string' ? [] : h.label));
    assert.deepEqual(
      parts.map((p) => p.value),
      ['← %x', '← %b (out)'],
    );
    const negf = regionDoc
      .getText()
      .split('\n')
      .findIndex((l) => l.includes('%x = arith.negf'));
    regionView.selection = new vscode.Selection(genericLine, 0, genericLine, 0);
    const command = parts[0]!.command!;
    const x = regionDoc.lineAt(negf).text.indexOf('%x');
    await vscode.commands.executeCommand(command.command, ...(command.arguments ?? []));
    await until('the operand is selected', () =>
      regionView.selection.isEqual(new vscode.Range(negf, x, negf, x + 2)),
    );
    assert.ok(regionView.selection.isEqual(new vscode.Range(negf, x, negf, x + 2)), '%x selected');

    await vscode.commands.executeCommand('mlirPassLens.undo');
    await until('the body closes', () => sameLines(closed));
    assert.deepEqual(shownLines(), closed);
    await vscode.window.tabGroups.close(
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .filter((t) => t.input instanceof vscode.TabInputText),
    );
  } finally {
    await rm(regionFile, { force: true });
  }

  // A long function: a gap of unused constants above the focus, then a screen
  // and more of its consumers, then %2, with a second gap between.
  const longFile = join(tmpdir(), `mlir-pass-lens-long-${process.pid}.mlir`);
  const constants = (name: string) =>
    Array.from({ length: 120 }, (_, i) => `  %${name}${i} = arith.constant ${i}.0 : f32`);
  await writeFile(
    longFile,
    [
      'func.func @h(%a: f32) -> f32 {',
      '  %0 = arith.addf %a, %a : f32',
      ...constants('u'),
      '  %1 = arith.mulf %0, %0 : f32',
      ...Array.from({ length: 80 }, (_, i) => `  %k${i} = arith.negf %1 : f32`),
      ...constants('w'),
      '  %2 = arith.subf %1, %0 : f32',
      '  return %2 : f32',
      '}',
    ].join('\n'),
  );
  try {
    const longEditor = await vscode.window.showTextDocument(vscode.Uri.file(longFile));
    longEditor.selection = new vscode.Selection(122, 3, 122, 3); // %1
    await vscode.commands.executeCommand('mlirPassLens.navigateValue');
    await vscode.commands.executeCommand('mlirPassLens.collapseIr');
    await until('the view opens folded', () => inNavView() && !shows('%u5 ='));
    const longView = vscode.window.activeTextEditor!;
    const doc = longView.document;
    const lineOf = (text: string) =>
      doc
        .getText()
        .split('\n')
        .findIndex((l) => l.includes(text));
    const onScreen = (line: number) =>
      longView.visibleRanges.some((r) => r.start.line <= line && line <= r.end.line);
    const top = () =>
      longView.revealRange(new vscode.Range(0, 0, 0, 0), vscode.TextEditorRevealType.AtTop);
    top();
    await until('the gap of constants folds', () => !onScreen(lineOf('%u5 =')));
    assert.ok(!onScreen(lineOf('%u5 =')), 'gap of constants folded');

    // Unfold that gap by hand, scroll it off screen, act elsewhere: it stays open.
    const lastUnused = lineOf('%u119 =');
    await vscode.commands.executeCommand('editor.unfold', { selectionLines: [lineOf('%0 =')] });
    // The editor scrolls to keep the cursor (on %1) in view: look just above it.
    await until('the gap opens', () => onScreen(lastUnused));
    assert.ok(onScreen(lastUnused), 'gap opened by hand');
    const subf = lineOf('%2 = arith.subf');
    longView.selection = new vscode.Selection(subf, 3, subf, 3);
    longView.revealRange(new vscode.Range(subf, 0, subf, 0), vscode.TextEditorRevealType.AtTop);
    await until('the opened gap scrolls away', () => !onScreen(lastUnused));
    assert.ok(!onScreen(lastUnused), 'opened gap off screen');
    await vscode.commands.executeCommand('mlirPassLens.hide');
    await until('the op is hidden', () => api.navigation.activeView()!.state.hidden.size === 1);
    const mulf = lineOf('%1 = arith.mulf');
    longView.revealRange(new vscode.Range(mulf, 0, mulf, 0), vscode.TextEditorRevealType.InCenter);
    await until('the gap scrolls back', () => onScreen(lastUnused));
    assert.ok(onScreen(lastUnused), 'gap off screen stays open after an action');

    // Ctrl+click on a use whose definition is hidden reveals it, as F12 does.
    // Hide %0 (collapse %1's producers), then follow %0's use in %1 the way
    // Ctrl+click does: the definition provider, then the editor moves there.
    const addf = lineOf('%0 = arith.addf');
    const shown = () => api.navigation.activeView()!.rendered.lines[addf]?.kind === 'source';
    longView.selection = new vscode.Selection(mulf, 3, mulf, 3);
    await vscode.commands.executeCommand('mlirPassLens.collapseProducers');
    await until('%0 is hidden', () => !shown());
    assert.ok(!shown(), '%0 hidden');
    const use = new vscode.Position(mulf, doc.lineAt(mulf).text.indexOf('%0'));
    // Asking alone (Ctrl+hover, Peek) changes nothing.
    const defs = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeDefinitionProvider',
      doc.uri,
      use,
    );
    assert.deepEqual(
      defs.map((d) => d.range.start.line),
      [addf],
    );
    // Nothing is expected to change, so there is no state to wait for.
    await settle(100);
    assert.ok(!shown(), 'still hidden after the provider alone');
    longView.selection = new vscode.Selection(use, use);
    await vscode.commands.executeCommand('editor.action.revealDefinition');
    await until(
      'the definition shows',
      () => shown() && longView.selection.active.line === addf && onScreen(addf),
    );
    assert.ok(shown(), 'definition shown');
    assert.equal(longView.selection.active.line, addf, 'cursor on the definition');
    assert.ok(onScreen(addf), 'definition on screen');
    await vscode.commands.executeCommand('mlirPassLens.undo');
    await until('the definition hides', () => !shown());
    assert.ok(!shown(), 'undo hides it again');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  } finally {
    await rm(longFile, { force: true });
  }

  // Open in Graph in a plain editor: a new view focused on the value, its graph a tab in front.
  const plain = await vscode.window.showTextDocument(source);
  plain.selection = new vscode.Selection(4, 3, 4, 3); // %1
  await vscode.commands.executeCommand('mlirPassLens.openInGraph');
  const tabsByGroup = () =>
    vscode.window.tabGroups.all.map((g) => g.tabs.map((t) => [t.label, t.isActive]));
  const graphInFront = [
    [
      ['chain.mlir', false],
      ['%1 · chain.mlir', false],
      ['Graph · %1 · chain.mlir', true],
    ],
  ];
  const tabsAre = (expected: unknown) => () =>
    JSON.stringify(tabsByGroup()) === JSON.stringify(expected);
  await until('the graph is in front', tabsAre(graphInFront));
  assert.deepEqual(tabsByGroup(), graphInFront);
  // In a view with a focus, Open in Graph on another op focuses it and opens the graph beside.
  // From the right-click menu, VS Code passes every command the document's URI.
  await vscode.window.tabGroups.close(graphTabs());
  await until('the graph closes', () => graphTabs().length === 0 && inNavView());
  const focused = vscode.window.activeTextEditor!;
  const subf = focused.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('%2 = arith.subf'));
  focused.selection = new vscode.Selection(subf, 3, subf, 3);
  await vscode.commands.executeCommand('mlirPassLens.openInGraph', focused.document.uri);
  const graphBeside = [
    [
      ['chain.mlir', false],
      ['%1 · chain.mlir', true],
    ],
    [['Graph · %1 · chain.mlir', true]],
  ];
  await until(
    'the graph opens beside',
    () => api.navigation.activeView()?.state.focus?.value?.name === '%2' && tabsAre(graphBeside)(),
  );
  assert.equal(api.navigation.activeView()?.state.focus?.value?.name, '%2');
  assert.deepEqual(tabsByGroup(), graphBeside);
  assert.equal(vscode.window.activeTextEditor?.document, focused.document, 'the view keeps keys');
  // The other right-click actions, the same way.
  const rightClick = async (action: string, line: number) => {
    focused.selection = new vscode.Selection(line, 3, line, 3);
    await vscode.commands.executeCommand(`mlirPassLens.${action}`, focused.document.uri);
  };
  const menuView = api.navigation.activeView()!;
  const negf = subf + 1;
  await rightClick('toggleSelect', negf);
  assert.ok(menuView.selection, 'probed');
  await rightClick('hide', negf);
  assert.equal(menuView.state.hidden.size, 1, 'hidden');
  await rightClick('undo', negf);
  await rightClick('traceToFocus', negf);
  assert.ok(menuView.state.trace, 'traced');
  await rightClick('clearTrace', negf);
  assert.equal(menuView.state.trace, undefined, 'trace cleared');
  await rightClick('focusHere', negf);
  assert.equal(menuView.state.focus?.value?.name, '%3', 'focused');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await until('the editors close', noEditors);

  // From a plain editor's right-click menu too, with the file's URI.
  const menuEditor = await vscode.window.showTextDocument(source);
  menuEditor.selection = new vscode.Selection(4, 3, 4, 3); // %1
  await vscode.commands.executeCommand('mlirPassLens.openInGraph', source.uri);
  await until('the graph opens', () => graphTabs().length === 1);
  assert.deepEqual(
    graphTabs().map((t) => t.label),
    ['Graph · %1 · chain.mlir'],
  );
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await until('the editors close', noEditors);

  // View as Graph on a raw dump: its navigation view in its place, with the graph of all IR beside.
  const rawEditor = await vscode.window.showTextDocument(source, { preview: false });
  rawEditor.selection = new vscode.Selection(4, 3, 4, 3); // %1
  await vscode.commands.executeCommand('mlirPassLens.viewAsGraph', source.uri);
  const wholeTabs = [
    [['Navigation · chain.mlir', true]],
    [['Graph · Navigation · chain.mlir', true]],
  ];
  await until('the graph opens beside', tabsAre(wholeTabs));
  assert.deepEqual(tabsByGroup(), wholeTabs);
  const wholeView = api.navigation.activeView()!;
  const drawn = () => graphModel(wholeView.graph, wholeView.state).nodes.map((n) => n.label);
  const everything = wholeView.graph.structure.ops.length + 2; // and the function's two arguments
  await until('the graph is drawn', () => drawn().length > 0);
  assert.equal(
    drawn().length,
    everything,
    'every op and argument is in the graph: no op in the function has a region',
  );
  assert.equal(wholeView.history.canUndo, false, 'drawing it is no change to undo');
  // A focus keeps it all; Show Only Focus leaves the op, and undo draws everything again.
  const mulfNode = graphModel(wholeView.graph, wholeView.state).nodes.find((n) =>
    n.label.startsWith('%1 = '),
  )!;
  await api.navigation.nodeCommand(wholeView, mulfNode.id, { kind: 'focusHere' });
  assert.equal(drawn().length, everything, 'nothing goes with the first focus');
  await api.navigation.viewCommand(wholeView, 'showOnlyFocus');
  assert.deepEqual(drawn(), [mulfNode.label]);
  await api.navigation.stepHistory(wholeView, 'undo');
  await api.navigation.stepHistory(wholeView, 'undo');
  assert.equal(drawn().length, everything, 'the whole graph again');
  // Read through a function: an assertion would narrow the property for the rest of the test.
  const wholeFocus = () => wholeView.state.focus?.value?.name;
  // Pinned, the op stays when the focus moves away, and after Unfocus and the next focus.
  await api.navigation.nodeCommand(wholeView, mulfNode.id, { kind: 'pin' });
  const unused = graphModel(wholeView.graph, wholeView.state).nodes.find((n) =>
    n.label.startsWith('%unused'),
  )!;
  await api.navigation.nodeCommand(wholeView, unused.id, { kind: 'focusHere' });
  await api.navigation.viewCommand(wholeView, 'showOnlyFocus');
  assert.deepEqual(drawn(), [unused.label, mulfNode.label]);
  // After each, the graph takes the keyboard back, which the next command needs.
  // The graph's title bar: everything around the focus. Unfocus works from the graph and the view.
  await vscode.commands.executeCommand('workbench.action.focusRightGroup');
  await vscode.commands.executeCommand('mlirPassLens.unfocus');
  await until('the focus is gone', () => wholeFocus() === undefined);
  assert.equal(wholeFocus(), undefined);
  assert.deepEqual(drawn(), [unused.label, mulfNode.label], 'Unfocus keeps what is shown');
  await undoInGraph('the focus is back', () => wholeFocus() === '%unused');
  await vscode.commands.executeCommand('mlirPassLens.showWholeGraph');
  await until('everything is shown', () => drawn().length === everything);
  assert.equal(drawn().length, everything, 'everything around the focus');
  assert.equal(wholeFocus(), '%unused', 'the focus stays');
  await vscode.commands.executeCommand('mlirPassLens.unfocus');
  await until('the focus is gone', () => wholeFocus() === undefined);
  assert.equal(wholeFocus(), undefined, 'unfocused from the graph');
  await undoInGraph('the focus is back', () => wholeFocus() === '%unused');
  assert.equal(wholeFocus(), '%unused', 'undone');
  await vscode.commands.executeCommand('workbench.action.focusLeftGroup');
  await vscode.commands.executeCommand('mlirPassLens.unfocus', wholeView.uri);
  assert.equal(wholeFocus(), undefined, 'unfocused from the view');
  assert.equal(wholeView.state.pinned.size, 1, 'still pinned');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await until('the editors close', noEditors);

  // Probe colours an op's direct producers and consumers and moves nothing; a trace dulls the rest.
  const chainEditor = await vscode.window.showTextDocument(source);
  chainEditor.selection = new vscode.Selection(5, 3, 5, 3); // %2
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await until('the view opens', inNavView);
  const marking = vscode.window.activeTextEditor!;
  const marked = () => api.navigation.documents.get(marking.document.uri)!;
  const lineOf = (text: string) =>
    marking.document
      .getText()
      .split('\n')
      .findIndex((l) => l.includes(text));
  const markingHover = async (text: string) => {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      marking.document.uri,
      new vscode.Position(lineOf(text), 3),
    );
    return hovers
      .flatMap((h) => h.contents)
      .map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
      .join('\n');
  };
  const roleAt = (text: string) => {
    const tint = marked().styles.roleLines.get(lineOf(text));
    return tint && `${tint.role}${tint.dull ? ' dull' : ''}`;
  };
  const cursor = new vscode.Selection(lineOf('%3 = '), 4, lineOf('%3 = '), 4);
  marking.selection = cursor;
  const stateBefore = marked().state;
  await click(await markingHover('%1 = '), 'Probe');
  assert.equal(roleAt('%1 = '), 'selected');
  assert.equal(roleAt('%0 = '), 'producer');
  assert.equal(roleAt('%c = '), 'producer');
  assert.equal(roleAt('%3 = '), 'consumer dull');
  assert.ok(marked().styles.outlined.has(lineOf('%2 = ')), 'the focus keeps an outline');
  assert.equal(marked().state, stateBefore, 'nothing to undo');
  assert.ok(marking.selection.isEqual(cursor), 'the cursor stays');
  await click(await markingHover('%1 = '), 'Clear Probe');
  assert.equal(marked().selection, undefined);
  assert.equal(roleAt('%3 = '), 'consumer');
  // Space: the op under the cursor, then not.
  await vscode.commands.executeCommand('mlirPassLens.toggleSelect');
  assert.equal(roleAt('%3 = '), 'selected');
  await vscode.commands.executeCommand('mlirPassLens.toggleSelect');
  assert.equal(marked().selection, undefined);
  // A click in the graph goes to an op's line and changes no colours; a probe from it does.
  const keyOf = (text: string) => {
    const line = sourceAt(marked().rendered, lineOf(text))!;
    return nodeKey(marked().lines.nodeLines.get(line)!);
  };
  await api.navigation.probe(marked(), { id: keyOf('%1 = '), direct: false });
  assert.equal(roleAt('%1 = '), 'selected');
  await api.navigation.revealNode(marked(), keyOf('%3 = '));
  assert.equal(marking.selection.active.line, lineOf('%3 = '));
  assert.equal(roleAt('%1 = '), 'selected', 'still probed');
  assert.equal(marked().state, stateBefore, 'nothing to undo');
  await api.navigation.probe(marked(), { id: keyOf('%2 = '), direct: false });
  assert.equal(marked().selection, undefined, 'back to the focus');
  // An action on several nodes from the graph is one change: one undo takes it back.
  const updates: unknown[] = [];
  const listening = api.navigation.onDidUpdateView((view) => updates.push(view));
  const several = ['%1 = ', '%2 = ', '%3 = '].map(keyOf);
  await api.navigation.nodesCommand(marked(), several, 'hide');
  assert.equal(marked().state.hidden.size, 2, 'both hidden, the focus not');
  assert.equal(updates.length, 1, 'drawn once');
  await api.navigation.stepHistory(marked(), 'undo');
  assert.equal(marked().state.hidden.size, 0, 'both back');
  await api.navigation.nodesCommand(marked(), several, 'pin');
  assert.equal(marked().state.pinned.size, 3);
  await api.navigation.nodesCommand(marked(), several, 'unpin');
  assert.equal(marked().state.pinned.size, 0);
  listening.dispose();
  // A trace wins over the probe made before it, and dulls what is off it.
  await click(await markingHover('%1 = '), 'Probe');
  await click(await markingHover('%1 = '), 'Trace');
  await until('the trace shows', () => marked().state.trace !== undefined);
  assert.equal(marked().selection, undefined, 'the trace shows');
  assert.equal(roleAt('%1 = '), 'producer');
  assert.equal(roleAt('%3 = '), 'consumer dull');
  assert.ok(marked().styles.faded.length > 0);
  // The focus's hover opens the graph and keeps the trace, which the graph can clear.
  await click(await markingHover('%2 = '), 'Graph');
  await until('the graph opens', hasGraphTab);
  assert.ok(
    vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .some((t) => t.input instanceof vscode.TabInputWebview),
    'the graph opened',
  );
  assert.ok(marked().state.trace, 'the trace stays');
  const focusKey = nodeKey(marked().state.focus!.node);
  await api.navigation.nodeCommand(marked(), focusKey, { kind: 'clearTrace' });
  assert.equal(marked().state.trace, undefined);
  assert.equal(roleAt('%3 = '), 'consumer');
  assert.deepEqual(marked().styles.faded, []);
  // A Levels choice collapses what is farther, as well as expanding.
  const levels = (count: number) =>
    vscode.commands.executeCommand('mlirPassLens.expandLevels', {
      view: Number(marking.document.uri.path.split('/')[1]),
      line: lineOf('%2 = '),
      character: 3,
      way: 'producers',
      levels: count,
    });
  await levels(2);
  assert.equal(roleAt('%c = '), 'producer');
  await levels(1);
  assert.equal(roleAt('%c = '), undefined);
  assert.equal(roleAt('%1 = '), 'producer');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await until('the editors close', noEditors);

  // Navigation View on a raw dump replaces it with a view with no focus; Raw Dump goes back.
  const raw = await vscode.window.showTextDocument(source);
  raw.selection = new vscode.Selection(4, 3, 4, 3); // %1
  await vscode.commands.executeCommand('mlirPassLens.openNavigationView');
  await until(
    'the view opens',
    () =>
      inNavView() &&
      vscode.window.tabGroups.activeTabGroup.activeTab?.label === 'Navigation · chain.mlir' &&
      shows('%unused'),
  );
  const unfocused = vscode.window.activeTextEditor!;
  const group = vscode.window.tabGroups.activeTabGroup;
  assert.equal(unfocused.document.uri.scheme, 'mlir-pass-lens-nav');
  assert.equal(group.activeTab?.label, 'Navigation · chain.mlir');
  assert.ok(
    !group.tabs.some(
      (t) => t.input instanceof vscode.TabInputText && t.input.uri.fsPath === source.uri.fsPath,
    ),
    'raw dump replaced',
  );
  assert.ok(
    shownLines().some((l) => l.startsWith('%unused')),
    'all IR shown',
  );
  assert.equal(unfocused.selection.active.line, 5, 'cursor kept (after the header line)');
  const unfocusedHovers = await vscode.commands.executeCommand<vscode.Hover[]>(
    'vscode.executeHoverProvider',
    unfocused.document.uri,
    new vscode.Position(5, 3),
  );
  const offer = unfocusedHovers
    .flatMap((h) => h.contents)
    .map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
    .join('\n');
  assert.ok(offer.includes('Focus') && !offer.includes('Trace'), offer);
  assert.ok(!offer.includes('Expand'), offer);
  const focusName = () => api.navigation.activeView()?.state.focus?.value?.name;
  await click(offer, 'Focus');
  await until('the focus is set', () => focusName() === '%1');
  assert.equal(focusName(), '%1');
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('the focus is gone', () => focusName() === undefined);
  assert.equal(focusName(), undefined, 'undo goes back to no focus');
  // With no focus, the hover's Graph focuses the value and opens the graph as a tab in the
  // view's group, in front of it; closing the graph leaves the view.
  const graphInGroup = () =>
    group.tabs.filter(
      (t) =>
        t.input instanceof vscode.TabInputWebview &&
        t.input.viewType.endsWith('mlirPassLens.graph'),
    );
  await click(offer, 'Graph');
  await until('the graph is in front', () => graphInGroup().some((t) => t.isActive));
  // The graph is the active tab, so the view is read directly.
  const unfocusedView = api.navigation.documents.get(unfocused.document.uri)!;
  assert.equal(unfocusedView.state.focus?.value?.name, '%1');
  assert.deepEqual(
    graphInGroup().map((t) => [t.label, t.isActive]),
    [['Graph · Navigation · chain.mlir', true]],
  );
  assert.equal(vscode.window.tabGroups.all.length, 1, 'not beside');
  await vscode.window.tabGroups.close(graphInGroup());
  await until(
    'the view is active',
    () => vscode.window.activeTextEditor?.document === unfocused.document,
  );
  assert.equal(vscode.window.activeTextEditor?.document, unfocused.document);
  await vscode.commands.executeCommand('mlirPassLens.undo');
  await until('the focus is gone', () => focusName() === undefined);
  await vscode.commands.executeCommand('mlirPassLens.showRawDump');
  await until(
    'the raw dump is back',
    () => vscode.window.activeTextEditor?.document.uri.fsPath === source.uri.fsPath,
  );
  assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, source.uri.fsPath);
  assert.equal(vscode.window.activeTextEditor?.selection.active.line, 4);
  assert.ok(
    !group.tabs.some((t) => t.label === 'Navigation · chain.mlir'),
    'the view gave its place back',
  );

  // Close the dump: the pass list empties and a diff of its dumps closes.
  const dumpTabs = () =>
    vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter(
        (t) =>
          t.input instanceof vscode.TabInputTextDiff &&
          t.input.modified.scheme === 'mlir-pass-lens-dump',
      );
  await vscode.commands.executeCommand('mlirPassLens.diffBeforeAfter', {
    kind: 'entry',
    entry: paired,
    dimmed: false,
  });
  assert.equal(dumpTabs().length, 1, 'a diff of the dump is open');
  await vscode.commands.executeCommand('mlirPassLens.closeDump');
  // Read through a function: an assertion would narrow the property for the rest of the test.
  const loadedPath = () => api.session.sources[0]?.source.path;
  assert.equal(loadedPath(), undefined);
  assert.equal(dumpTabs().length, 0, 'the diff closed with the dump');

  // With nothing loaded, Open Current File (the empty pass list's button) opens the MLIR file in the editor.
  await vscode.window.showTextDocument(source);
  await vscode.commands.executeCommand('mlirPassLens.openAsDumpFile');
  assert.equal(loadedPath(), source.uri.fsPath);

  // Same for a dump too large for VS Code to give extensions a text editor (over 50 MB).
  const big = join(tmpdir(), `mlir-pass-lens-big-${process.pid}.mlir`);
  const dump =
    '// -----// IR Dump After CSE (cse) //----- //\n' + 'func.func @f() {\n  return\n}\n';
  await writeFile(big, dump.repeat(Math.ceil((51 * 1024 * 1024) / dump.length)));
  try {
    await vscode.commands.executeCommand('mlirPassLens.closeDump');
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(big));
    await until(
      'the file is open',
      () => vscode.window.tabGroups.activeTabGroup.activeTab?.label === basename(big),
    );
    assert.equal(vscode.window.activeTextEditor, undefined, 'no text editor for a large file');
    await vscode.commands.executeCommand('mlirPassLens.openAsDumpFile');
    assert.equal(loadedPath(), big);
  } finally {
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await vscode.commands.executeCommand('mlirPassLens.closeDump');
    await rm(big, { force: true });
  }
  await checkLoadingProgress(api, join(fixtures, 'single/follow.mlir'));
  await checkSeveralDumps(api, fixtures);
  await checkStateOfVersion1(join(fixtures, 'single/follow.mlir'));
  await checkQuotedNameSetting();

  // Next / Previous Pass follow the focus into the neighbouring dump by its location.
  await vscode.commands.executeCommand(
    'mlirPassLens.openDumpFile',
    vscode.Uri.file(join(fixtures, 'single/follow.mlir')),
  );
  // Read through a function: earlier assertions narrowed it to undefined.
  const activeEditor = () => vscode.window.activeTextEditor;
  const cse = api.session.sources[0]!.entries.find((e) => e.primary.header.passArg === 'cse')!;
  await vscode.commands.executeCommand('mlirPassLens.openPass', {
    kind: 'entry',
    entry: cse,
    dimmed: false,
  });
  const cseEditor = activeEditor()!;
  const mulf = cseEditor.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('arith.mulf'));
  cseEditor.selection = new vscode.Selection(mulf, 3, mulf, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  const focusOf = () => {
    const view = api.navigation.activeView()!;
    return `${view.source.label} ${view.state.focus?.value?.name} ${view.state.focus?.node.kind === 'op' ? view.state.focus.node.op.name : ''}`;
  };
  assert.equal(focusOf(), 'cse %1 arith.mulf');
  await vscode.commands.executeCommand('mlirPassLens.nextPass');
  assert.equal(focusOf(), 'canonicalize %1 arith.mulf');
  await vscode.commands.executeCommand('mlirPassLens.nextPass');
  assert.equal(focusOf(), 'fold %0 arith.mulf', 'by location, renamed');
  await vscode.commands.executeCommand('mlirPassLens.previousPass');
  assert.equal(focusOf(), 'canonicalize %1 arith.mulf');
  const navTabs = vscode.window.tabGroups.all
    .flatMap((g) => g.tabs)
    .filter(
      (t) => t.input instanceof vscode.TabInputText && t.input.uri.scheme === 'mlir-pass-lens-nav',
    );
  assert.equal(navTabs.length, 1, 'each step replaces the view');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await vscode.commands.executeCommand('mlirPassLens.closeDump');

  // A pass that splits the focus: all it became is shown, in a file of dumps too.
  const split = await vscode.window.showTextDocument(
    vscode.Uri.file(join(fixtures, 'single/split.mlir')),
  );
  const matmul = split.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('linalg.matmul'));
  split.selection = new vscode.Selection(matmul, 3, matmul, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  const groupSize = () => {
    const view = api.navigation.activeView()!;
    const shown = visibleNodes(view.graph, view.state);
    return [...view.state.group.keys()].filter((key) => shown.has(key)).length;
  };
  assert.equal(groupSize(), 0);
  await vscode.commands.executeCommand('mlirPassLens.nextPass');
  assert.equal(focusOf(), 'quantized-matmul %7 linalg.generic', 'the op whose result is used');
  assert.equal(groupSize(), 8);
  await vscode.commands.executeCommand('mlirPassLens.nextPass');
  assert.equal(focusOf(), 'canonicalize %17 linalg.generic');
  assert.equal(groupSize(), 8, 'the next step keeps the group');
  await vscode.commands.executeCommand('mlirPassLens.previousPass');
  await vscode.commands.executeCommand('mlirPassLens.previousPass');
  assert.equal(focusOf(), 'cse %2 linalg.matmul');

  // The same steps from the graph, which stays in its tab and keeps the keyboard.
  await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
  await vscode.commands.executeCommand('workbench.action.focusRightGroup');
  const tabLabels = () =>
    vscode.window.tabGroups.all.map((g) => g.tabs.map((t) => t.label).join(', '));
  const activeTab = () => vscode.window.tabGroups.activeTabGroup.activeTab?.label;
  await vscode.commands.executeCommand('mlirPassLens.nextPass');
  const atSplit = ['split.mlir, %7 · quantized-matmul.mlir', 'Graph · %7 · quantized-matmul.mlir'];
  const labelsAre = (expected: string[]) => () =>
    JSON.stringify(tabLabels()) === JSON.stringify(expected);
  await until(
    'the step shows',
    () => labelsAre(atSplit)() && activeTab() === 'Graph · %7 · quantized-matmul.mlir',
  );
  assert.deepEqual(tabLabels(), atSplit);
  assert.equal(activeTab(), 'Graph · %7 · quantized-matmul.mlir');
  // Two clicks at once make one step.
  await Promise.all([
    vscode.commands.executeCommand('mlirPassLens.nextPass'),
    vscode.commands.executeCommand('mlirPassLens.nextPass'),
  ]);
  const atCanonicalize = ['split.mlir, %17 · canonicalize.mlir', 'Graph · %17 · canonicalize.mlir'];
  await until('the step shows', labelsAre(atCanonicalize));
  assert.deepEqual(tabLabels(), atCanonicalize);
  // The page draws the new view.
  const stepped = join(tmpdir(), `mlir-pass-lens-step-${process.pid}.svg`);
  const { showSaveDialog: askWhere } = window;
  window.showSaveDialog = async () => vscode.Uri.file(stepped);
  try {
    // A new view's page draws it a moment after the tabs change; saving before then fails.
    const savedStep = async () => {
      await rm(stepped, { force: true });
      await vscode.commands.executeCommand('mlirPassLens.saveGraphSvgDark');
      return readFile(stepped, 'utf8').catch(() => '');
    };
    await until('the new pass is drawn', async () =>
      (await savedStep()).includes('%17 = linalg.generic'),
    );
    const drawn = await savedStep();
    assert.ok(drawn.includes('%17 = linalg.generic') && !drawn.includes('%7 ='), 'the new pass');
  } finally {
    window.showSaveDialog = askWhere;
    await rm(stepped, { force: true });
  }
  // A step in the navigation view takes the graph along; a whole graph stays whole.
  await vscode.commands.executeCommand('mlirPassLens.showWholeGraph');
  await vscode.commands.executeCommand('workbench.action.focusLeftGroup');
  await vscode.commands.executeCommand('mlirPassLens.previousPass');
  await until(
    'the step shows',
    () => labelsAre(atSplit)() && activeTab() === '%7 · quantized-matmul.mlir',
  );
  assert.deepEqual(tabLabels(), atSplit);
  assert.equal(activeTab(), '%7 · quantized-matmul.mlir');
  assert.equal(api.navigation.activeView()!.state.whole, true);
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');

  // An op at a fused location goes back to every op it was made of.
  const fused = await vscode.window.showTextDocument(
    vscode.Uri.file(join(fixtures, 'single/fused.mlir')),
  );
  const execute = fused.document
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('= stream.async.execute'));
  fused.selection = new vscode.Selection(execute, 3, execute, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await vscode.commands.executeCommand('mlirPassLens.previousPass');
  assert.equal(focusOf(), 'iree-stream-elide-async-copies %4 stream.async.dispatch');
  assert.equal(groupSize(), 3, 'the dispatches it was made of');

  // Hide Locations folds the alias lines and leaves the text, the cursor and the focus alone.
  const locView = activeEditor()!;
  const hiding = () =>
    vscode.workspace.getConfiguration('mlirPassLens').get('navigation.hideLocations');
  const aliases = () => shownLines().filter((l) => l.startsWith('#loc'));
  const toTop = () =>
    locView.revealRange(new vscode.Range(0, 0, 0, 0), vscode.TextEditorRevealType.AtTop);
  const hoverAt = async (text: string, name: string) => {
    const at = locView.document.positionAt(locView.document.getText().indexOf(text));
    const column = locView.document.lineAt(at.line).text.indexOf(name) + 1;
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      locView.document.uri,
      new vscode.Position(at.line, column),
    );
    return hovers.flatMap((h) => h.contents.map((c) => (c as vscode.MarkdownString).value)).join();
  };
  const textBefore = locView.document.getText();
  const cursorBefore = locView.selection;
  const focusBefore = focusOf();
  toTop();
  await until('aliases show', () => aliases().length > 0);
  assert.ok(aliases().length > 0, 'aliases shown at first');
  assert.ok(!(await hoverAt('%7 = linalg.matmul', '%7')).includes('Location:'));
  try {
    await vscode.commands.executeCommand('mlirPassLens.hideLocations');
    await until('the setting changes', () => hiding() === true);
    toTop();
    // A fold is made from a selection on the gap: the fold can show before the cursor is back.
    await until(
      'aliases fold and the cursor is back',
      () => aliases().length === 0 && locView.selection.isEqual(cursorBefore),
    );
    assert.equal(hiding(), true);
    assert.deepEqual(aliases(), [], 'aliases folded');
    assert.equal(locView.document.getText(), textBefore);
    assert.ok(locView.selection.isEqual(cursorBefore), 'cursor kept');
    assert.equal(focusOf(), focusBefore);
    // The hover tells a location the view hides, with its aliases looked up.
    const callsite = 'Location: `callsite("two.mlir":9:8 at "two.mlir":1:1)`';
    const matmulHover = await hoverAt('%7 = linalg.matmul', '%7');
    assert.ok(matmulHover.includes(callsite), matmulHover);
    const storeHover = await hoverAt('tensor.store %7', 'iree_tensor_ext');
    assert.ok(storeHover.includes(callsite), storeHover);
    // Passes are still matched by location.
    await vscode.commands.executeCommand('mlirPassLens.nextPass');
    assert.equal(focusOf(), 'iree-stream-schedule-execution %6 stream.async.dispatch');
    await vscode.commands.executeCommand('mlirPassLens.previousPass');
    assert.equal(focusOf(), focusBefore);
  } finally {
    await vscode.commands.executeCommand('mlirPassLens.showLocations');
  }
  await until('the setting changes', () => hiding() === false);
  assert.equal(hiding(), false);
  // Neither the toggle nor the cleanup of its folds, a moment later, scrolls the view.
  const middle = new vscode.Range(70, 0, 70, 0);
  const firstLine = () => locView.visibleRanges[0]!.start.line;
  locView.revealRange(middle, vscode.TextEditorRevealType.AtTop);
  // A scroll that is not needed (a view that fits) raises no event: wait a moment.
  await settle(150);
  const firstBefore = firstLine();
  await vscode.commands.executeCommand('mlirPassLens.hideLocations');
  await until('the setting changes', () => hiding() === true);
  // A scroll by the folding is what is looked for, so there is no state to wait on.
  await settle(200);
  assert.equal(firstLine(), firstBefore, 'hiding keeps the scroll position');
  await vscode.commands.executeCommand('mlirPassLens.showLocations');
  // The folds are cleaned up 1.5 s after the toggle. A scroll by that cleanup is
  // what is looked for, so no state can be waited on: wait it out.
  await settle(1800);
  assert.equal(firstLine(), firstBefore, 'showing keeps the scroll position');
  toTop();
  await until('aliases show', () => aliases().length > 0);
  assert.ok(aliases().length > 0, 'aliases shown again');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');

  // The hover on a memref says what last modified it, with a link to that line.
  const memorySource = await vscode.workspace.openTextDocument(join(fixtures, 'nav/memory.mlir'));
  const memoryEditor = await vscode.window.showTextDocument(memorySource);
  const copyLine = memorySource
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('memref.copy'));
  memoryEditor.selection = new vscode.Selection(copyLine, 3, copyLine, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await until('the view opens', inNavView);
  const memoryView = activeEditor()!.document;
  const memoryLines = memoryView.getText().split('\n');
  const copyAt = memoryLines.findIndex((l) => l.includes('memref.copy'));
  const fillAt = memoryLines.findIndex((l) => l.includes('linalg.fill'));
  const bufferHover = (
    await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      memoryView.uri,
      new vscode.Position(copyAt, memoryLines[copyAt]!.indexOf('%buf') + 1),
    )
  )
    .flatMap((h) => h.contents.map((c) => (c as vscode.MarkdownString).value))
    .join('\n');
  assert.ok(
    bufferHover.includes(
      `Last modified by \`linalg.fill\` as \`%a\` at [line ${fillAt + 1}](command:revealLine`,
    ),
    bufferHover,
  );
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');

  await checkGroups(api, fixtures);
}

/**
 * Grouping from the graph's menus: the naming box (Enter, Escape, empty), the
 * cycle prompt, rename, ungroup and undo, with the navigation view's lines unchanged.
 */
async function checkGroups(api: ExtensionApi, fixtures: string): Promise<void> {
  const source = await vscode.workspace.openTextDocument(join(fixtures, 'nav/loop.mlir'));
  const editor = await vscode.window.showTextDocument(source);
  const at = source
    .getText()
    .split('\n')
    .findIndex((l) => l.includes('%s = arith.addf'));
  editor.selection = new vscode.Selection(at, 3, at, 3);
  await vscode.commands.executeCommand('mlirPassLens.navigateValue');
  await until('the loop view opens', inNavView);
  const view = api.navigation.activeView()!;
  await api.navigation.viewCommand(view, 'showWholeGraph');
  await api.navigation.viewCommand(view, 'expandAllRegions');
  const ids = (...prefixes: string[]) =>
    prefixes.map(
      (p) => graphModel(view.graph, view.state).nodes.find((n) => n.label.startsWith(p))!.id,
    );
  const groups = () => graphModel(view.graph, view.state).nodes.filter((n) => n.kind === 'group');
  const linesBefore = shownLines();

  const window = vscode.window as {
    -readonly [K in keyof typeof vscode.window]: (typeof vscode.window)[K];
  };
  const { showInputBox, showWarningMessage } = window;
  let asked: vscode.InputBoxOptions | undefined;
  const answer = (text: string | undefined) => {
    window.showInputBox = async (options) => ((asked = options), text);
  };
  try {
    // Not offered for ops in different regions.
    assert.equal(canGroupNodes(view, ids('%next', '%s =')), true);
    assert.equal(canGroupNodes(view, ids('%next', '%out')), false);

    // Escape in the naming box: no group.
    answer(undefined);
    await groupNodes(api.navigation, view, ids('%next', '%s ='));
    assert.equal(groups().length, 0, 'Escape makes no group');
    assert.equal(asked?.placeHolder, '%s = arith.addf', 'the default name is greyed');
    assert.ok(!asked?.value, 'the box starts empty');

    // A name; each action is one undo step, so two undos take back a rename and the grouping.
    answer('update');
    await groupNodes(api.navigation, view, ids('%next', '%s ='));
    assert.deepEqual(
      groups().map((g) => g.label),
      ['update'],
    );
    assert.deepEqual(shownLines(), linesBefore, 'groups change only the graph');
    const key0 = groups()[0]!.id;
    answer('renamed');
    await groupCommand(api.navigation, view, key0, 'rename');
    assert.deepEqual(
      groups().map((g) => g.label),
      ['renamed'],
    );
    await api.navigation.stepHistory(view, 'undo');
    assert.deepEqual(
      groups().map((g) => g.label),
      ['update'],
      'one undo takes back the rename',
    );
    await api.navigation.stepHistory(view, 'undo');
    assert.equal(groups().length, 0, 'the next takes the grouping back');

    // Its chevron opens it: its ops are back, in a box named for it. Two undos take back
    // the opening, then the grouping.
    answer('update');
    await groupNodes(api.navigation, view, ids('%next', '%s ='));
    await setGroupOpen(api.navigation, view, groups()[0]!.id, true);
    assert.equal(groups().length, 0, 'an open group is no node');
    assert.equal(ids('%next', '%s =').length, 2, 'its ops are drawn');
    assert.deepEqual(
      graphModel(view.graph, view.state)
        .boxes.filter((b) => b.group)
        .map((b) => b.label),
      ['update'],
    );
    await api.navigation.stepHistory(view, 'undo');
    assert.deepEqual(
      groups().map((g) => g.label),
      ['update'],
      'one undo closes it again',
    );
    await api.navigation.stepHistory(view, 'undo');
    assert.equal(groups().length, 0, 'the next takes the grouping back');

    // Enter with nothing typed names it after its last op.
    answer('');
    await groupNodes(api.navigation, view, ids('%next', '%s ='));
    assert.deepEqual(
      groups().map((g) => g.label),
      ['%s = arith.addf'],
    );
    const key = groups()[0]!.id;

    // Rename to nothing gives the default back; to a name, the name.
    answer('step');
    await groupCommand(api.navigation, view, key, 'rename');
    assert.deepEqual(
      groups().map((g) => g.label),
      ['step'],
    );
    assert.equal(asked?.title, 'Rename Group');
    answer('  ');
    await groupCommand(api.navigation, view, key, 'rename');
    assert.deepEqual(
      groups().map((g) => g.label),
      ['%s = arith.addf'],
    );

    // Ungroup leaves the ops; undo brings the group back.
    await groupCommand(api.navigation, view, key, 'ungroup');
    assert.equal(groups().length, 0);
    assert.equal(ids('%next', '%s =').length, 2, 'its ops stay in the graph');
    await api.navigation.stepHistory(view, 'undo');
    assert.equal(groups().length, 1, 'undo takes the ungrouping back');
    await groupCommand(api.navigation, view, key, 'ungroup');

    // Ops with one in between: declining makes no group, accepting adds it.
    let warned = '';
    window.showWarningMessage = (async (message: string) => (
      (warned = message),
      undefined
    )) as typeof showWarningMessage;
    answer('x');
    await groupNodes(api.navigation, view, ids('%m', '%next'));
    assert.equal(groups().length, 0, 'declining makes no group');
    assert.ok(warned.includes('%in'), warned);
    window.showWarningMessage = (async () => 'Add to Group') as typeof showWarningMessage;
    await groupNodes(api.navigation, view, ids('%m', '%next'));
    assert.equal(groups().length, 1);
    assert.deepEqual(shownLines(), linesBefore, 'groups change only the graph');
  } finally {
    window.showInputBox = showInputBox;
    window.showWarningMessage = showWarningMessage;
  }
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

const openDumpFile = (path: string) =>
  vscode.commands.executeCommand('mlirPassLens.openDumpFile', vscode.Uri.file(path));

/** Close Dump from a dump's header. */
const closeDump = (open: OpenSource) =>
  vscode.commands.executeCommand('mlirPassLens.closeDump', { kind: 'header', open });

/** Adding an op to `graph.quotedNameOps`, or setting it to null, relabels it in an open graph. */
async function checkQuotedNameSetting(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'mlir-pass-lens-quoted-'));
  const file = join(dir, 'wrap.mlir');
  const svgFile = join(dir, 'wrap.svg');
  await writeFile(
    file,
    [
      'func.func @f(%a: f32) -> f32 {',
      '  %0 = my.wrap "inner"(%a) : (f32) -> f32',
      '  %1 = torch.operator "onnx.Relu"(%0) : (f32) -> f32',
      '  return %1 : f32',
      '}',
    ].join('\n'),
  );
  const window = vscode.window as {
    -readonly [K in keyof typeof vscode.window]: (typeof vscode.window)[K];
  };
  const { showSaveDialog } = window;
  window.showSaveDialog = async () => vscode.Uri.file(svgFile);
  const config = vscode.workspace.getConfiguration('mlirPassLens');
  // The graph is laid out again after the setting changes: export until the drawing shows it.
  const drawn = async (...labels: string[]) => {
    for (let waited = 0; ; waited += 200) {
      await vscode.commands.executeCommand('workbench.action.focusRightGroup');
      await vscode.commands.executeCommand('mlirPassLens.saveGraphSvgDark');
      const svg = (await readFile(svgFile, 'utf8')).replace(/&quot;/g, '"');
      if (labels.every((label) => svg.includes(label))) return;
      assert.ok(waited < 10_000, `the graph shows ${labels.join(', ')}: ${svg.slice(0, 200)}`);
      await settle(50);
    }
  };
  try {
    const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
    editor.selection = new vscode.Selection(1, 3, 1, 3);
    await vscode.commands.executeCommand('mlirPassLens.navigateValue');
    await until('the view opens', inNavView);
    await vscode.commands.executeCommand('mlirPassLens.viewAsGraph');
    await until('the graph opens', hasGraphTab);
    await drawn('%0 = my.wrap', '%1 = "onnx.Relu"');
    await config.update(
      'graph.quotedNameOps',
      { 'my.wrap': 'callee' },
      vscode.ConfigurationTarget.Global,
    );
    await drawn('%0 = "inner"', '%1 = "onnx.Relu"');
    // The user's value replaces the last one: my.wrap is no longer added.
    await config.update(
      'graph.quotedNameOps',
      { 'torch.operator': null },
      vscode.ConfigurationTarget.Global,
    );
    await drawn('%0 = my.wrap', '%1 = torch.operator');
  } finally {
    window.showSaveDialog = showSaveDialog;
    await config.update('graph.quotedNameOps', undefined, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await rm(dir, { recursive: true, force: true });
  }
}

async function closeAllDumps(api: ExtensionApi): Promise<void> {
  for (const open of api.session.sources) await closeDump(open);
}

async function until(what: string, condition: () => boolean | Promise<boolean>): Promise<void> {
  for (let waited = 0; !(await condition()); waited += 20) {
    assert.ok(waited < 20_000, `timed out waiting until ${what}`);
    await settle(20);
  }
}

/** What tells that a dump is loading: each progress shown, with when it ended. */
async function checkLoadingProgress(api: ExtensionApi, small: string): Promise<void> {
  interface Shown {
    /** The notification's text; undefined for the bar on the pass list. */
    title: string | undefined;
    /** The dumps open when it ended. */
    openAtEnd?: string[];
    ended: boolean;
  }
  const shown: Shown[] = [];
  const openPaths = () => api.session.sources.map((s) => s.source.path);
  const bars = () => shown.filter((p) => p.title === undefined);
  const notifications = () => shown.filter((p) => p.title !== undefined);
  const allEnded = () => shown.length > 0 && shown.every((p) => p.ended);

  const window = vscode.window as {
    -readonly [K in 'withProgress' | 'showErrorMessage']: (typeof vscode.window)[K];
  };
  const { withProgress, showErrorMessage } = window;
  const errors: string[] = [];
  window.showErrorMessage = async (message: string) => {
    errors.push(message);
    return undefined;
  };
  window.withProgress = (options, task) => {
    const { location } = options;
    const onPassList = typeof location === 'object' && location.viewId === 'mlirPassLens.passList';
    assert.ok(onPassList || location === vscode.ProgressLocation.Notification);
    const progress: Shown = { title: options.title, ended: false };
    shown.push(progress);
    return withProgress(options, async (...args) => {
      const result = await task(...args);
      progress.openAtEnd = openPaths();
      progress.ended = true;
      return result;
    });
  };

  // Lines with locations take the longest to load: this takes a few seconds.
  const large = join(tmpdir(), `mlir-pass-lens-large-${process.pid}.mlir`);
  const empty = join(tmpdir(), `mlir-pass-lens-empty-${process.pid}.mlir`);
  const constants = Array.from(
    { length: 10_000 },
    (_, i) => `  %${i} = arith.constant ${i} : index loc("model.mlir":${i}:3)\n`,
  ).join('');
  const dump = `// -----// IR Dump After CSE (cse) //----- //\nfunc.func @f() {\n${constants}  return\n}\n`;
  await writeFile(large, dump.repeat(150));
  await writeFile(empty, 'no dumps here\n');
  try {
    // A small dump: the bar only, no flashing notification.
    await openDumpFile(small);
    await until('the progress ends', allEnded);
    assert.deepEqual(shown, [{ title: undefined, openAtEnd: [small], ended: true }]);
    await closeAllDumps(api);

    // A large one: a notification names it while it loads, and both stay until it is open.
    const named = (path: string) => `Loading pass dumps from ${basename(path)}…`;
    for (const open of [
      () => openDumpFile(large),
      () => vscode.commands.executeCommand('mlirPassLens.reload'),
    ]) {
      shown.length = 0;
      const before = api.session.sources;
      const opened = open();
      await until('the notification shows', () => notifications().length > 0);
      assert.equal(api.session.sources, before, 'it shows while the dump is still loading');
      assert.ok(!shown.some((p) => p.ended));
      await opened;
      await until('the progress ends', allEnded);
      assert.deepEqual(shown, [
        { title: undefined, openAtEnd: [large], ended: true },
        { title: named(large), openAtEnd: [large], ended: true },
      ]);
    }

    // The same dump is opened again meanwhile: the first load and its progress end at once.
    await closeAllDumps(api);
    shown.length = 0;
    const first = openDumpFile(large);
    await until('the notification shows', () => notifications().length > 0);
    const again = openDumpFile(large);
    await first;
    await until(
      'the first progress ends',
      () => shown[0]?.ended === true && shown[1]?.ended === true,
    );
    assert.ok(shown[0]!.ended && shown[1]!.ended, 'the first progress ended');
    assert.deepEqual(openPaths(), [], 'while the second load goes on');
    assert.ok(!bars()[1]!.ended, 'with its progress');
    // Another dump meanwhile has its own progress, and is listed after it though it is loaded first.
    await openDumpFile(small);
    await until('the small dump is listed', () => bars()[2]!.ended);
    assert.deepEqual(openPaths(), [small]);
    assert.ok(!bars()[1]!.ended, "the large one's goes on");
    await again;
    await until('the progress ends', allEnded);
    assert.deepEqual(openPaths(), [large, small]);

    // Closing a dump while it reloads: it doesn't come back.
    shown.length = 0;
    const [open] = api.session.sources;
    const reloading = vscode.commands.executeCommand('mlirPassLens.reload', {
      kind: 'header',
      open,
    });
    await until('the notification shows', () => notifications().length > 0);
    await closeDump(open!);
    await reloading;
    await until('the progress ends', allEnded);
    assert.deepEqual(openPaths(), [small]);

    // A load that fails: the progress ends and the error says why.
    assert.deepEqual(errors, []);
    shown.length = 0;
    await openDumpFile(empty);
    await until('the progress ends', allEnded);
    assert.deepEqual(errors, [`No pass dumps found in ${empty}.`]);
    assert.deepEqual(openPaths(), [small], 'what was open stays');
  } finally {
    window.withProgress = withProgress;
    window.showErrorMessage = showErrorMessage;
    await closeAllDumps(api);
    for (const path of [large, empty]) await rm(path, { force: true });
  }
}

/** Several dump files and folders open at once. */
async function checkSeveralDumps(api: ExtensionApi, fixtures: string): Promise<void> {
  const { session } = api;
  const temp = await mkdtemp(join(tmpdir(), 'mlir-pass-lens-several-'));
  const [o2, o3] = [join(temp, 'o2/dump.mlir'), join(temp, 'o3/dump.mlir')];
  for (const path of [o2, o3]) {
    await mkdir(join(path, '..'));
    await copyFile(join(fixtures, 'single/follow.mlir'), path);
  }
  const tree = join(temp, 'tree/out');
  await cp(join(fixtures, 'tree/out'), tree, { recursive: true });

  const openPaths = () => session.sources.map((s) => s.source.path);
  const entryRow = (open: OpenSource, pass: string) => ({
    kind: 'entry' as const,
    entry: open.entries.find((e) => e.primary.header.passArg === pass)!,
    dimmed: false,
  });
  const provider = api.passList['provider'];
  const rows = (parent?: PassListElement) =>
    provider.getChildren(parent).map((row) => {
      const { label, description } = provider.getTreeItem(row);
      return `${label as string}${description ? ` (${description as string})` : ''}`;
    });
  const allIds = (parent?: PassListElement): string[] =>
    provider.getChildren(parent).flatMap((row) => [provider.getTreeItem(row).id!, ...allIds(row)]);
  const passes = (parent?: PassListElement): PassListElement[] =>
    provider.getChildren(parent).flatMap((row) => (row.kind === 'entry' ? [row] : passes(row)));
  const openTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).map((t) => t.label);
  const activeText = () => vscode.window.activeTextEditor!.document.getText();

  const window = vscode.window as {
    -readonly [K in 'showInformationMessage' | 'showQuickPick']: (typeof vscode.window)[K];
  };
  const { showInformationMessage, showQuickPick } = window;
  const messages: string[] = [];
  window.showInformationMessage = async (message: string) => {
    messages.push(message);
    return undefined;
  };
  try {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    // With one dump: its header, then its passes beside it.
    await openDumpFile(o2);
    const alone = rows();
    assert.equal(alone[0], 'dump.mlir (3 passes · 683 B)');
    assert.equal(alone[1], '');
    assert.ok(alone.length > 2);
    const [first] = session.sources;
    await vscode.commands.executeCommand('mlirPassLens.openPass', entryRow(first!, 'cse'));
    await vscode.commands.executeCommand('workbench.action.keepEditor');
    const cseText = activeText();

    // Two more, at the same time: each has its own header with its rows below, in the order asked for.
    await Promise.all([
      session.open({ kind: 'folder', path: tree }),
      session.open({ kind: 'file', path: o3 }),
    ]);
    const root = openPaths()[1]!;
    assert.deepEqual(openPaths(), [o2, root, o3]);
    assert.ok(root.startsWith(tree));
    assert.equal(session.sources[0], first, 'the first is left as it was');
    assert.equal(new Set(session.sources.map((s) => s.generation)).size, 3);
    const headers = rows();
    assert.equal(headers.length, 3, headers.join());
    assert.equal(headers[0], 'dump.mlir (o2 · 3 passes · 683 B)');
    assert.equal(headers[2], 'dump.mlir (o3 · 3 passes · 683 B)');
    assert.deepEqual(rows(provider.getChildren()[0]), alone.slice(2));
    const ids = allIds();
    assert.equal(new Set(ids).size, ids.length, 'row ids are unique');
    // Its tabs still resolve.
    const uri = vscode.window.activeTextEditor!.document.uri;
    assert.equal(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString(), cseText);

    // Opening an open one again, also by the folder above its root, reloads it in its place.
    const [, secondBefore, thirdBefore] = session.sources;
    await vscode.commands.executeCommand('mlirPassLens.openDumpFolder', vscode.Uri.file(root));
    assert.deepEqual(openPaths(), [o2, root, o3]);
    assert.notEqual(session.sources[1]!.generation, secondBefore!.generation);
    await symlink(join(temp, 'o3'), join(temp, 'link'));
    await openDumpFile(join(temp, 'link/dump.mlir'));
    assert.deepEqual(openPaths(), [o2, root, join(temp, 'link/dump.mlir')]);
    await openDumpFile(o3);
    assert.deepEqual(openPaths(), [o2, root, o3]);
    assert.notEqual(session.sources[2]!.generation, thirdBefore!.generation);
    assert.equal(session.sources[0], first);

    // The filter is for all of them.
    api.passList['setFilter']('cse');
    assert.ok(passes().length >= 2);
    for (const row of passes())
      assert.ok(row.kind === 'entry' && row.entry.primary.header.passArg === 'cse');
    api.passList['setFilter']('');

    // Compare Selected on passes of two dumps: the title tells them apart, the one listed first on the left.
    const third = session.sources[2]!;
    const pair = [entryRow(third, 'cse'), entryRow(first!, 'cse')];
    await vscode.commands.executeCommand('mlirPassLens.compareSelected', pair[0], pair);
    const compared = vscode.window.tabGroups.activeTabGroup.activeTab!;
    assert.match(compared.label, /^o2\/dump\.mlir: cse ↔ o3\/dump\.mlir: cse/);
    assert.ok(compared.input instanceof vscode.TabInputTextDiff);
    assert.ok(compared.input.original.path.includes('/o2/dump.mlir/'));
    assert.ok(compared.input.modified.path.includes('/o3/dump.mlir/'));
    await vscode.commands.executeCommand('workbench.action.keepEditor');

    // Neighboring passes are of the same dump: the last pass of o2 has no next one in what follows.
    const last = first!.entries[first!.entries.length - 1]!;
    await vscode.commands.executeCommand('mlirPassLens.openPass', {
      kind: 'entry',
      entry: last,
      dimmed: false,
    });
    await vscode.commands.executeCommand('mlirPassLens.openNavigationView');
    await vscode.commands.executeCommand('mlirPassLens.nextPass');
    assert.deepEqual(messages, ['No later pass changed this IR.']);
    await vscode.commands.executeCommand('mlirPassLens.previousPass');
    const stepped = api.navigation.activeView()!;
    assert.ok(stepped.source.uri.path.includes('/o2/dump.mlir/'));
    messages.length = 0;
    await vscode.commands.executeCommand('mlirPassLens.diffWithPrevious', {
      kind: 'entry',
      entry: third.entries[0]!,
      dimmed: false,
    });
    assert.equal(messages.length, 1, 'the first pass of o3 has no previous one');
    assert.match(messages[0]!, /^No earlier dump/);

    // Reload on one header leaves the others alone.
    await vscode.commands.executeCommand('mlirPassLens.openPass', entryRow(third, 'cse'));
    await vscode.commands.executeCommand('workbench.action.keepEditor');
    await vscode.commands.executeCommand('mlirPassLens.reload', {
      kind: 'header',
      open: session.sources[1]!,
    });
    assert.equal(session.sources[0], first);
    assert.equal(session.sources[2], third);

    // From the Command Palette, Reload asks which one.
    let offered: string[] = [];
    window.showQuickPick = (async (items: (vscode.QuickPickItem & { open: OpenSource })[]) => {
      offered = items.map((i) => `${i.description}/${i.label}`);
      return items[1];
    }) as unknown as typeof vscode.window.showQuickPick;
    const { generation } = session.sources[1]!;
    await vscode.commands.executeCommand('mlirPassLens.reload');
    assert.deepEqual(offered, ['o2/dump.mlir', '/ir', 'o3/dump.mlir']);
    assert.ok(session.sources[1]!.generation > generation);
    assert.equal(session.sources[0], first);

    // Close one: its tab, its view and the diff with it close; the other dump's tab stays.
    assert.equal(openTabs().length, 4, openTabs().join());
    await closeDump(first!);
    await until('its tabs close', () => openTabs().length === 1);
    assert.deepEqual(openPaths(), [root, o3]);
    assert.deepEqual(openTabs(), ['cse (After).mlir']);
    assert.equal(activeText(), cseText, 'of o3, which holds the same');
    assert.ok(vscode.window.activeTextEditor!.document.uri.path.includes('/o3/dump.mlir/'));
    assert.equal(rows()[1], 'dump.mlir (3 passes · 683 B)', 'no other has its name now');

    // Back to one: its passes are beside the header again.
    await closeDump(session.sources[0]!);
    assert.deepEqual(rows(), alone);
    // Its tab is from before a reload: it still closes with it.
    await vscode.commands.executeCommand('mlirPassLens.reload');
    await vscode.commands.executeCommand('mlirPassLens.closeDump');
    assert.deepEqual(openPaths(), []);
    assert.deepEqual(rows(), []);
    assert.deepEqual(openTabs(), []);
  } finally {
    window.showInformationMessage = showInformationMessage;
    window.showQuickPick = showQuickPick;
    await closeAllDumps(api);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await rm(temp, { recursive: true, force: true });
  }
}

/** Version 1.0 kept one open dump with the workspace, not a list of them. */
async function checkStateOfVersion1(path: string): Promise<void> {
  const memento = (values: Record<string, unknown>): vscode.Memento => ({
    keys: () => Object.keys(values),
    get: (key: string) => values[key],
    update: async (key: string, value: unknown) => void (values[key] = value),
  });
  const before = new Session();
  const open = await before.open({ kind: 'file', path });
  assert.ok(open);
  const { generation, contents } = open;
  before.dispose();

  const saved = { 'mlirPassLens.openDump': { kind: 'file', path, load: { generation, contents } } };
  const session = new Session();
  const recent = new RecentDumps(memento({}), memento(saved), session);
  const gone = { kind: 'file' as const, path: `${path}.gone` };
  session.restore([gone, ...recent.lastOpen()]);
  // What is still loading is kept too: the window may be reloaded meanwhile.
  assert.equal(session.toSave().length, 2);
  await session.restored(generation);
  await until('both loads end', () => !session.restoring);
  assert.deepEqual(
    session.sources.map((s) => [s.source.path, s.generation]),
    [[path, generation]],
    'the one that is gone is left out',
  );
  assert.deepEqual(recent.lastOpen(), [{ kind: 'file', path, load: { generation, contents } }]);
  // Another load never has the generation of one from before.
  const again = await session.open({ kind: 'file', path });
  assert.ok(again && again.generation > generation);
  recent.dispose();
  session.dispose();
}
