import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_QUOTED_NAME_OPS } from '../../src/core/graph/quotedName';

interface Contribution {
  command: string;
  title?: string;
  icon?: string;
  category?: string;
  when?: string;
}

const root = join(__dirname, '../..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  contributes: {
    commands: Contribution[];
    menus: Record<string, (Contribution & { submenu?: string })[]>;
    keybindings: (Contribution & { key: string })[];
    views: Record<string, { id: string }[]>;
    viewsWelcome: { view: string; contents: string }[];
    configuration: { properties: Record<string, { default: unknown; description?: string }> };
  };
};
const { commands, menus, keybindings, views } = manifest.contributes;
const ids = new Set(commands.map((c) => c.command));

/** Every command the extension must contribute, by title. */
const EXPECTED_COMMANDS = [
  'Open Dump File…',
  'Open Dump Folder…',
  'Show Dump Flags',
  'Show Tutorial',
  'Show User Guide',
  'Open Recent Dump…',
  'Filter',
  'Clear Filter',
  'Group By…',
  'Show Unchanged Passes',
  'Hide Unchanged Passes',
  'Reload',
  'Collapse All',
  'Collapse IR',
  'Show All IR',
  'Reset View',
  'Clear Trace',
  'Undo',
  'Redo',
  'Reveal in Source',
  'Expand Producers',
  'Expand This Operand',
  'Expand Consumers',
  'Collapse Producers',
  'Collapse This Operand',
  'Collapse Consumers',
  'Focus Here',
  'Probe / Clear Probe',
  'Open Region',
  'Close Region',
  'Unhide',
  'Unhide All',
  'Show Hidden Nodes',
  'Hide Hidden Nodes',
  'Open in New View',
  'Trace to Focus',
  'Next Connection',
  'Navigate Value',
  'Open as Dump File',
  'Open After',
  'Open Before',
  'Reveal in File',
  'Diff with Previous',
  'Diff Before / After',
  'Compare Selected',
  'Select for Compare',
  'Compare with Selected',
  'Strip Locations',
  'View as Graph',
  'Open in Graph',
  'Show Whole Graph',
  'Show Only Producers and Consumers',
  'Save as SVG (Transparent)…',
  'Save as SVG (Light)…',
  'Save as SVG (Dark)…',
  'Save as PNG (Transparent)…',
  'Save as PNG (Light)…',
  'Save as PNG (Dark)…',
  'Copy as PNG (Transparent)',
  'Copy as PNG (Light)',
  'Copy as PNG (Dark)',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('package.json contributions', () => {
  it('contributes every command the spec lists, under the MLIR Pass Lens category', () => {
    const titles = new Set(commands.map((c) => c.title));
    expect(EXPECTED_COMMANDS.filter((t) => !titles.has(t))).toEqual([]);
    for (const c of commands) {
      expect(c.command).toMatch(/^mlirPassLens\./);
      expect(c.category).toBe('MLIR Pass Lens');
    }
  });

  it('only hides internal commands from the Command Palette', () => {
    const hidden = menus['commandPalette']!.filter((m) => m.when === 'false').map((m) => m.command);
    expect(hidden.sort()).toEqual(
      [
        'mlirPassLens.expandLevels',
        'mlirPassLens.goToDefinition',
        'mlirPassLens.goToDefinitionAt',
        'mlirPassLens.graphRedo',
        'mlirPassLens.graphUndo',
        'mlirPassLens.openPass',
        'mlirPassLens.viewActions',
      ].sort(),
    );
  });

  it('references only contributed commands from menus and keybindings', () => {
    const referenced = [
      ...Object.values(menus).flatMap((items) =>
        items.flatMap((i) => (i.command ? [i.command] : [])),
      ),
      ...keybindings.map((k) => k.command),
    ];
    expect(referenced.filter((c) => !ids.has(c))).toEqual([]);
  });

  it('contributes every command the code registers', () => {
    const registered = sourceFiles(join(root, 'src')).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      const direct = [
        ...text.matchAll(/(?:registerCommand|command)\(\s*'(mlirPassLens\.\w+)'/g),
      ].map((m) => m[1]!);
      // Navigation actions are registered from a table as `mlirPassLens.${name}`.
      const table =
        /const actions: Record<string, Action> = \{([\s\S]*?)\n\s*\};/.exec(text)?.[1] ?? '';
      const fromTable = [...table.matchAll(/^\s*(\w+):/gm)].map((m) => `mlirPassLens.${m[1]}`);
      return [...direct, ...fromTable];
    });
    expect(registered.length).toBeGreaterThan(40);
    expect(registered.filter((c) => !ids.has(c))).toEqual([]);
    expect([...ids].filter((c) => !registered.includes(c))).toEqual([]);
  });

  it('puts every editor and explorer entry inside the MLIR Pass Lens submenu', () => {
    expect(menus['editor/context']!.map((m) => m.submenu)).toEqual(['mlirPassLens.editor']);
    expect(menus['explorer/context']!.map((m) => m.submenu)).toEqual(['mlirPassLens.explorer']);
  });

  it('puts the pass arrows, Show Whole Graph, Show Only Producers and Consumers, hidden nodes and one menu of exports in the title bar of a graph', () => {
    const titleBar = menus['editor/title']!.filter((m) => m.when?.includes('mlirPassLens.graph'));
    expect(titleBar.map((m) => m.command ?? m.submenu)).toEqual([
      'mlirPassLens.previousPass',
      'mlirPassLens.nextPass',
      'mlirPassLens.showWholeGraph',
      'mlirPassLens.showOnlyProducersAndConsumers',
      'mlirPassLens.showHiddenNodes',
      'mlirPassLens.hideHiddenNodes',
      'mlirPassLens.graphExport',
    ]);
    // One of the two at a time, only when there is something hidden to show.
    const hidden = titleBar.filter((m) => m.command?.endsWith('HiddenNodes'));
    expect(hidden.map((m) => m.when)).toEqual([
      "activeWebviewPanelId == 'mlirPassLens.graph' && mlirPassLens.graphHasHidden && !mlirPassLens.graphHiddenShown",
      "activeWebviewPanelId == 'mlirPassLens.graph' && mlirPassLens.graphHiddenShown",
    ]);
    // Only with a focus, which it keeps with its producers and consumers.
    for (const menu of ['editor/title', 'commandPalette'])
      expect(
        menus[menu]!.find((m) => m.command === 'mlirPassLens.showOnlyProducersAndConsumers')?.when,
      ).toBe("activeWebviewPanelId == 'mlirPassLens.graph' && mlirPassLens.graphHasFocus");
    for (const id of ['mlirPassLens.showHiddenNodes', 'mlirPassLens.hideHiddenNodes'])
      expect(commands.find((c) => c.command === id)?.icon).toMatch(/^\$\(eye/);
    expect(menus['mlirPassLens.graphExport']!.map((m) => m.command).sort()).toEqual(
      [...ids].filter((id) => /\.(save|copy)Graph/.test(id)).sort(),
    );
  });

  it('binds navigation keys only in navigation views and their graphs', () => {
    const graphKeys = keybindings.filter((k) => k.command.startsWith('mlirPassLens.graph'));
    for (const k of graphKeys) expect(k.when).toBe("activeWebviewPanelId == 'mlirPassLens.graph'");
    expect(graphKeys.map((k) => k.key).sort()).toEqual(['ctrl+shift+z', 'ctrl+y', 'ctrl+z']);
    const navKeys = keybindings.filter(
      (k) => k.command !== 'mlirPassLens.navigateValue' && !graphKeys.includes(k),
    );
    for (const k of navKeys) expect(k.when).toContain('resourceScheme == mlir-pass-lens-nav');
    expect(
      keybindings
        .filter((k) => !graphKeys.includes(k))
        .map((k) => k.key)
        .sort(),
    ).toEqual(
      [
        'alt+down',
        'alt+enter',
        'alt+shift+down',
        'alt+shift+up',
        'alt+up',
        'ctrl+alt+n',
        'ctrl+shift+z',
        'ctrl+y',
        'ctrl+z',
        'enter',
        'f12',
        'space',
      ].sort(),
    );
  });

  it('keeps View as Graph among the first title-bar buttons of a navigation view', () => {
    // VS Code shows at most 9 title-bar buttons and moves the rest, the last in
    // order first, into the … menu; other extensions add buttons at order 0.
    const order = (m: Contribution & { group?: string }) =>
      Number(/^navigation@(-?[\d.]+)$/.exec(m.group ?? '')?.[1]);
    const navButtons = (menus['editor/title'] as (Contribution & { group?: string })[]).filter(
      (m) =>
        m.when?.startsWith('resourceScheme == mlir-pass-lens-nav') &&
        m.group?.startsWith('navigation'),
    );
    const graph = navButtons.find((m) => m.command === 'mlirPassLens.viewAsGraph')!;
    expect(order(graph)).toBeLessThan(0);
    const before = navButtons.filter((m) => order(m) < order(graph)).map((m) => m.command);
    expect(before.sort()).toEqual(['mlirPassLens.nextPass', 'mlirPassLens.previousPass']);
  });

  it('has the pass arrows in the title bar of a navigation view and of a graph', () => {
    for (const command of ['mlirPassLens.previousPass', 'mlirPassLens.nextPass'])
      for (const menu of ['editor/title', 'commandPalette'])
        expect(menus[menu]!.find((m) => m.command === command)?.when).toBe(
          "resourceScheme == mlir-pass-lens-nav || activeWebviewPanelId == 'mlirPassLens.graph'",
        );
  });

  it('has View as Graph next to Navigation View on a raw dump, and on a view without a focus', () => {
    const titleBar = menus['editor/title'] as (Contribution & { group?: string })[];
    const raw = titleBar.filter((m) => m.when?.startsWith('resourceScheme != mlir-pass-lens-nav'));
    expect(raw.map((m) => [m.command, m.group])).toEqual([
      ['mlirPassLens.openNavigationView', 'navigation@0'],
      ['mlirPassLens.viewAsGraph', 'navigation@0.5'],
    ]);
    const graph = [...titleBar, ...menus['commandPalette']!].filter(
      (m) => m.command === 'mlirPassLens.viewAsGraph',
    );
    for (const m of graph) expect(m.when).not.toContain('hasFocus');
  });

  it('keeps Show All IR in the title bar of a collapsed view after Unfocus', () => {
    const titleBar = menus['editor/title'] as Contribution[];
    const showAll = titleBar.find((m) => m.command === 'mlirPassLens.showAllIr');
    expect(showAll?.when).toContain('irCollapsed');
    expect(showAll?.when).not.toContain('hasFocus');
  });

  it('has Reload and Close Dump in the title bar for one open dump, and on the headers of several', () => {
    const when = (menu: string, command: string) =>
      menus[menu]!.filter((m) => m.command === command).map((m) => m.when);
    const header = 'view == mlirPassLens.passList && viewItem == dumpHeaderOfSeveral';
    for (const command of ['mlirPassLens.reload', 'mlirPassLens.closeDump']) {
      const [title, ...others] = when('view/title', command);
      expect(title).toContain('!mlirPassLens.severalLoaded');
      expect(others).toEqual([]);
      // As a button and in the right-click menu.
      expect(when('view/item/context', command)).toEqual([header, header]);
    }
  });

  it('opens more dumps from the menu of a pass list that has one', () => {
    const open = menus['view/title']!.filter((m) => m.command?.startsWith('mlirPassLens.open'));
    expect(open.map((m) => m.command)).toEqual([
      'mlirPassLens.openDumpFile',
      'mlirPassLens.openDumpFolder',
      'mlirPassLens.openRecent',
    ]);
  });

  it('links dump flags, the tutorial and the user guide from the empty pass list', () => {
    const contents = manifest.contributes.viewsWelcome.map((w) => w.contents).join('\n');
    for (const id of ['showDumpFlags', 'showTutorial', 'showUserGuide'])
      expect(contents).toContain(`(command:mlirPassLens.${id})`);
  });

  it('ships the tutorial and user guide, with their pictures', () => {
    const shipped = readFileSync(join(root, '.vscodeignore'), 'utf8').split('\n');
    expect(shipped).toEqual(
      expect.arrayContaining([
        '!docs/tutorial.md',
        '!docs/user-guide.md',
        '!docs/images/guide/**',
        '!docs/images/icons/**',
        '!docs/images/!(filter|memory|open-dump|overview).png',
      ]),
    );
  });

  it('uses the mlirPassLens prefix for views', () => {
    for (const view of Object.values(views).flat()) expect(view.id).toMatch(/^mlirPassLens\./);
  });
});

describe('settings', () => {
  const properties = manifest.contributes.configuration.properties;

  it('declares exactly the spec settings with their defaults', () => {
    expect(Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, v.default]))).toEqual({
      'mlirPassLens.showUnchangedPasses': false,
      'mlirPassLens.passListGrouping': 'auto',
      'mlirPassLens.phaseProfiles': [],
      'mlirPassLens.navigation.openBeside': false,
      'mlirPassLens.navigation.memoryFlow': true,
      'mlirPassLens.navigation.hideLocations': false,
      'mlirPassLens.trace.skipTrivialSources': true,
      'mlirPassLens.diff.stripLocations': true,
      'mlirPassLens.graph.quotedNameOps': Object.fromEntries(BUILT_IN_QUOTED_NAME_OPS),
      'mlirPassLens.graph.insAndOuts': 'grouped',
    });
    for (const p of Object.values(properties)) expect(p.description).toBeTruthy();
  });

  it('reads every setting through readSetting', () => {
    // settings.ts defines readSetting itself.
    const code = sourceFiles(join(root, 'src'))
      .filter((f) => !f.endsWith('settings.ts'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(code).not.toMatch(/getConfiguration\('mlirPassLens'\)\.get/);
    for (const key of Object.keys(properties)) {
      const name = key.slice('mlirPassLens.'.length);
      expect(code, `${name} is read`).toMatch(new RegExp(`'${name.replace('.', '\\.')}'`));
    }
  });
});
