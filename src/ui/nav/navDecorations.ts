import * as vscode from 'vscode';
import type { Badge, ChainTint, LineStyles, LineTint } from '../../core/nav/lineStyles';
import type { Tint } from '../../core/nav/nodeTint';
import { gapSummary, type LocationText } from '../../core/nav/render';
import { tipColumn } from '../../core/nav/tipColumn';
import { badgeText, chainEndBar, hasLevel } from './badgeText';
import { levelColors, SHADES, SUB_SHADES, tintShade } from './levelColors';

type Color = string | vscode.ThemeColor;

/**
 * Every tint there is a decoration for: focus, related, and each shade of
 * producers, consumers and loop nodes, with the shades of steps into a region.
 */
const TINTS: Tint[] = [
  { role: 'focus', level: undefined },
  { role: 'related', level: undefined },
  ...(['producer', 'consumer', 'loop'] as const).flatMap((role) =>
    Array.from({ length: SHADES }, (_, i) =>
      Array.from({ length: SUB_SHADES + 1 }, (_, step) => ({
        role,
        level: i + 1,
        ...(step > 0 ? { steps: [step] } : {}),
      })),
    ).flat(),
  ),
];

/** The tint whose colours a line has: a selected node the focus's. */
function colored(tint: LineTint): Tint {
  const { role, level, steps } = tint;
  if (role === 'selected') return { role: 'focus', level: undefined };
  return { role, level, ...(steps && { steps }) };
}

function tintKey(tint: Tint): string {
  return hasLevel(tint.role) ? `${tint.role}:${tintShade(tint.level, tint.steps)}` : tint.role;
}

/**
 * Options in a tint's colours. Focus and related use theme colours;
 * producers, consumers and loop nodes dull with their level, which theme colours
 * can't express, so they get a light and a dark variant.
 */
function tinted<T extends vscode.ThemableDecorationRenderOptions>(
  tint: Tint,
  make: (background: Color, foreground: Color, tint: Tint) => T,
): T | { light: T; dark: T } {
  const { role } = tint;
  if (hasLevel(role)) {
    const shade = tintShade(tint.level, tint.steps);
    const colors = (theme: 'light' | 'dark') => {
      const c = levelColors(role, shade, theme);
      return make(c.background, c.foreground, tint);
    };
    return { light: colors('light'), dark: colors('dark') };
  }
  return make(
    new vscode.ThemeColor(`mlirPassLens.${role}Background`),
    new vscode.ThemeColor(`mlirPassLens.${role}Foreground`),
    tint,
  );
}

/** One decoration type per tint. */
class TintTypes implements vscode.Disposable {
  private readonly types: Map<string, vscode.TextEditorDecorationType>;

  constructor(
    make: (
      background: Color,
      foreground: Color,
      tint: Tint,
    ) => vscode.ThemableDecorationRenderOptions,
    fixed: vscode.DecorationRenderOptions = {},
  ) {
    this.types = new Map(
      TINTS.map((tint) => [
        tintKey(tint),
        vscode.window.createTextEditorDecorationType({ ...fixed, ...tinted(tint, make) }),
      ]),
    );
  }

  set(editor: vscode.TextEditor, items: [Tint, vscode.Range][]): void {
    const byKey = new Map<string, vscode.Range[]>();
    for (const [tint, range] of items) {
      const key = tintKey(tint);
      const list = byKey.get(key);
      if (list) list.push(range);
      else byKey.set(key, [range]);
    }
    for (const [key, type] of this.types) editor.setDecorations(type, byKey.get(key) ?? []);
  }

  dispose(): void {
    for (const type of this.types.values()) type.dispose();
  }
}

/** The decoration types of navigation views. None of them is clickable (argument labels are inlay hints). */
export class NavDecorations implements vscode.Disposable {
  // The scrollbar shows where the focus, its producers and consumers sit in the dump.
  private readonly line = new TintTypes(
    (background, foreground, tint) => ({
      backgroundColor: background,
      ...(tint.role === 'related' ? {} : { overviewRulerColor: foreground }),
    }),
    { isWholeLine: true, overviewRulerLane: vscode.OverviewRulerLane.Center },
  );
  private readonly regionBar = new TintTypes((_, foreground) => ({ borderColor: foreground }), {
    isWholeLine: true,
    borderStyle: 'solid',
    borderWidth: '0 0 0 2px',
  });
  // Drawn in the indentation, taking no width, so the line keeps its own indentation.
  private readonly useSiteMarker = new TintTypes((_, foreground) => ({
    before: { contentText: '↳', color: foreground, width: '2ch', margin: '0 0 0 -2ch' },
  }));
  /** Badges carry their text, so each decoration carries its colours too. */
  private readonly badge = vscode.window.createTextEditorDecorationType({});
  /** The arguments a line declares, badge and name, inline. */
  private readonly tip = vscode.window.createTextEditorDecorationType({});
  /** The empty badge slot on lines without a badge. */
  private readonly blanks = new BlankSlots();
  /** The trace's ops in the scrollbar, in a lane of their own beside their roles. */
  private readonly trace = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    overviewRulerColor: new vscode.ThemeColor('mlirPassLens.traceOutline'),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });
  /** The focus while another op is selected. */
  private readonly outlined = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    outline: '1px solid',
    outlineColor: new vscode.ThemeColor('mlirPassLens.focusForeground'),
    overviewRulerColor: new vscode.ThemeColor('mlirPassLens.focusForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Center,
  });
  /** The ops the focus was followed to from another pass, in the scrollbar; their bar is in the badge slot. */
  private readonly group = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    overviewRulerColor: new vscode.ThemeColor('mlirPassLens.groupMark'),
    overviewRulerLane: vscode.OverviewRulerLane.Right,
  });
  private readonly useSiteName = vscode.window.createTextEditorDecorationType({
    textDecoration: 'underline',
  });
  private readonly context = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    opacity: '0.55',
  });
  /** The text off a trace. */
  private readonly faded = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    opacity: '0.45',
  });
  /** Hidden nodes, while the view shows them: as faded as the text off a trace. */
  private readonly hiddenNode = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    opacity: '0.45',
  });
  /** `← %m as %s at line 3` after an op using a memref last modified under another name. */
  private readonly modified = vscode.window.createTextEditorDecorationType({});
  /** The `⋯ 42 lines` summary after the line a gap folds under. */
  private readonly gapSummary = vscode.window.createTextEditorDecorationType({});

  /**
   * Location text that is hidden. Without a width rather than `display: none`,
   * where the editor can't place the cursor. The letter spacing also makes the
   * editor measure the line, not count its characters.
   */
  private readonly hidden = vscode.window.createTextEditorDecorationType({
    textDecoration: 'none; font-size: 0',
    letterSpacing: '0',
  });
  /** Per editor, the document version and the locations hidden in it: a large view has thousands. */
  private readonly hiddenIn = new WeakMap<
    vscode.TextEditor,
    { version: number; locations: LocationText | undefined }
  >();

  /** Hides a view's `loc(...)` text, or shows it again (undefined). */
  hideLocations(editor: vscode.TextEditor, locations: LocationText | undefined): void {
    const { version } = editor.document;
    const before = this.hiddenIn.get(editor);
    if (before ? before.version === version && before.locations === locations : !locations) return;
    this.hiddenIn.set(editor, { version, locations });
    // The header is the document's first line.
    const ranges = (locations?.spans ?? []).map(
      ({ line, start, end }) => new vscode.Range(line + 1, start, line + 1, end),
    );
    editor.setDecorations(this.hidden, ranges);
  }

  /** `base`: the styles without a selection, whose badges keep their room, so selecting moves no text. */
  apply(
    editor: vscode.TextEditor,
    styles: LineStyles,
    gaps: readonly { line: number; end: number }[],
    base = styles,
  ): void {
    const doc = editor.document;
    const whole = (line: number) => new vscode.Range(line, 0, line, 0);
    const textStart = (line: number) => {
      const at = line < doc.lineCount ? doc.lineAt(line).firstNonWhitespaceCharacterIndex : 0;
      return new vscode.Range(line, at, line, at);
    };
    this.line.set(
      editor,
      [...styles.roleLines].flatMap(([line, tint]) =>
        tint.dull ? [] : [[colored(tint), whole(line)] as [Tint, vscode.Range]],
      ),
    );
    this.regionBar.set(
      editor,
      [...styles.regionBars].map(([line, tint]) => [
        tint.dull ? { role: 'related', level: undefined } : colored(tint),
        whole(line),
      ]),
    );
    // One marker per line, however many captured names it has.
    const markers = new Map(styles.useSites.map((u) => [u.line, u.role]));
    this.useSiteMarker.set(
      editor,
      [...markers].map(([line, role]) => [{ role, level: undefined }, textStart(line)]),
    );
    const neutral = new vscode.ThemeColor('editorInlayHint.foreground');
    // Each line's badge: its op's, else its closest argument's.
    const column = badgeColumn(styles);
    // One slot as wide as the widest badge and a space, on every line, so
    // the badges line up and so does the IR after them.
    const chars = widestBadge([...column.values(), ...badgeColumn(base).values()]) + 1;
    const width = `${chars}ch`;
    const badges: vscode.DecorationOptions[] = [];
    for (const [line, badge] of column) {
      if (line >= doc.lineCount) continue;
      const op = styles.badges.get(line);
      const inGroup = styles.group.has(line);
      const css = [
        op === badge && clickable(op) ? 'cursor: pointer' : chainEndBar(badge),
        inGroup && GROUP_BAR,
      ]
        .filter(Boolean)
        .join('; ');
      badges.push({
        range: whole(line),
        renderOptions: tinted(colored(badge), (_, color) => ({
          before: {
            contentText: badgeText(badge),
            color: badge.dull && !badge.outlined ? neutral : color,
            ...(inGroup ? barredSlot(width) : { width }),
            fontWeight: 'bold',
            // The only way to give decoration text a pointer or a bar: CSS after `none;`.
            ...(css && { textDecoration: `none; ${css}` }),
          },
        })),
      });
    }
    // The bar runs on past lines without a badge: an op's further lines, and its regions.
    for (const line of styles.group) {
      if (column.has(line) || line >= doc.lineCount) continue;
      const before = {
        contentText: BLANK,
        ...barredSlot(width),
        textDecoration: `none; ${GROUP_BAR}`,
      };
      badges.push({ range: whole(line), renderOptions: { before } });
    }
    editor.setDecorations(this.badge, badges);
    this.blanks.set(editor, width, new Set([...column.keys(), ...styles.group]));
    // Each argument line's arguments, badge and name, grey: one piece of
    // text, as VS Code orders decorations at one position as it likes.
    const argumentsOn = new Map<number, (typeof styles.argumentBadges)[number][]>();
    for (const a of styles.argumentBadges) {
      argumentsOn.set(a.line, [...(argumentsOn.get(a.line) ?? []), a]);
    }
    const tips: vscode.DecorationOptions[] = [];
    for (const [line, args] of argumentsOn) {
      if (line >= doc.lineCount) continue;
      const text = doc.lineAt(line).text;
      const at = tipColumn(text, args[0]!.start);
      const tip = args.map((a) => `${badgeText(a)} ${text.slice(a.start, a.end)}`).join(' ');
      // After a symbol the tip needs a space on both sides; at the text's start, only after.
      const lead = at > 0 && text[at - 1] !== ' ' ? ' ' : '';
      tips.push({
        range: new vscode.Range(line, at, line, at),
        renderOptions: { before: { contentText: `${lead}${tip} `, color: neutral } },
      });
    }
    editor.setDecorations(this.tip, tips);
    editor.setDecorations(
      this.useSiteName,
      styles.useSites.map((u) => new vscode.Range(u.line, u.start, u.line, u.end)),
    );
    // Fading covers the dimmed lines too: one opacity a line.
    const dimmed = styles.faded.length > 0 ? [] : [...styles.context];
    editor.setDecorations(this.context, dimmed.map(whole));
    editor.setDecorations(
      this.faded,
      styles.faded.map((run) => new vscode.Range(run.start, 0, run.end, 0)),
    );
    // Off a trace they are faded already.
    editor.setDecorations(
      this.hiddenNode,
      (styles.faded.length > 0 ? [] : [...styles.hidden]).map(whole),
    );
    editor.setDecorations(this.outlined, [...styles.outlined].map(whole));
    editor.setDecorations(this.group, [...styles.group].map(whole));
    editor.setDecorations(this.trace, [...styles.traceLines].map(whole));
    const modified = new vscode.ThemeColor('mlirPassLens.modifiedLabel');
    editor.setDecorations(
      this.modified,
      [...styles.modifiedLabels]
        .filter(([line]) => line < doc.lineCount)
        .map(([line, contentText]) => {
          const { end } = doc.lineAt(line).range;
          const after = { contentText, color: modified, margin: '0 0 0 2ch' };
          return { range: new vscode.Range(end, end), renderOptions: { after } };
        }),
    );
    this.applyGapSummaries(editor, gaps);
  }

  /** Puts the `⋯ 42 lines` summary on the given (folded) gaps only. */
  applyGapSummaries(
    editor: vscode.TextEditor,
    gaps: readonly { line: number; end: number }[],
  ): void {
    const doc = editor.document;
    const color = new vscode.ThemeColor('editorInlayHint.foreground');
    editor.setDecorations(
      this.gapSummary,
      gaps.map((g) => {
        const end =
          g.line < doc.lineCount ? doc.lineAt(g.line).range.end : new vscode.Position(g.line, 0);
        return {
          range: new vscode.Range(end, end),
          renderOptions: {
            after: { contentText: gapSummary(g.end - g.line), color, margin: '0 0 0 1em' },
          },
        };
      }),
    );
  }

  dispose(): void {
    for (const types of [this.line, this.regionBar, this.useSiteMarker]) {
      types.dispose();
    }
    this.blanks.dispose();
    for (const type of [
      this.badge,
      this.tip,
      this.trace,
      this.outlined,
      this.group,
      this.useSiteName,
      this.context,
      this.faded,
      this.hiddenNode,
      this.modified,
      this.gapSummary,
      this.hidden,
    ]) {
      type.dispose();
    }
  }
}

/**
 * Each line's badge: its op's, else its closest argument's; or the argument's
 * when a selection is about that and not about the op.
 */
function badgeColumn(styles: LineStyles): Map<number, ChainTint & Partial<Badge>> {
  const column = new Map<number, ChainTint & Partial<Badge>>(styles.argumentSummaries);
  for (const [line, badge] of styles.badges) {
    const argument = column.get(line);
    if (!argument || !badge.dull || argument.dull) column.set(line, badge);
  }
  return column;
}

function widestBadge(badges: readonly ChainTint[]): number {
  return badges.reduce((widest, badge) => Math.max(widest, badgeText(badge).length), 1);
}

/** Whether clicking a badge expands or collapses its op: a producer, consumer or loop node with somewhere to go. */
export function clickable(badge: ChainTint): boolean {
  return hasLevel(badge.role) && !badge.chainEnd && !badge.beyond;
}

/** A no-break space: VS Code draws no decoration for empty text. */
const BLANK = '\u00a0';

/** Room between the group's bar and the text. */
const BAR_GAP = 4;

/** The group's bar, at the end of the badge slot. In CSS, as a decoration's border has no single side. */
const GROUP_BAR =
  'box-sizing: border-box; border-right: 2px solid var(--vscode-mlirPassLens-groupMark)';

/** The badge slot with the bar in it, as wide as the others. */
function barredSlot(width: string): { width: string; margin: string } {
  return { width: `calc(${width} - ${BAR_GAP}px)`, margin: `0 ${BAR_GAP}px 0 0` };
}

/** Lines per blank-slot decoration type: an update sets again only the chunks it changes. */
const CHUNK = 1024;

/**
 * Empty badge slots on the lines without a badge. Setting a range on every
 * line of a large view is slow, so the lines are split into chunks, each
 * its own decoration type, set again only when its lines change.
 */
class BlankSlots implements vscode.Disposable {
  private readonly types = new Map<string, vscode.TextEditorDecorationType>();
  /** Per editor, what each chunk type it shows was set for. */
  private readonly shown = new WeakMap<vscode.TextEditor, Map<string, string>>();

  set(editor: vscode.TextEditor, width: string, badged: ReadonlySet<number>): void {
    const doc = editor.document;
    const shown = this.shown.get(editor) ?? new Map<string, string>();
    this.shown.set(editor, shown);
    const skipped = new Map<number, number[]>();
    for (const line of badged) {
      const chunk = Math.floor(line / CHUNK);
      skipped.set(chunk, [...(skipped.get(chunk) ?? []), line]);
    }
    const wanted = new Set<string>();
    for (let chunk = 0; chunk * CHUNK < doc.lineCount; chunk++) {
      const key = `${width}:${chunk}`;
      wanted.add(key);
      const skip = (skipped.get(chunk) ?? []).sort((a, b) => a - b);
      const signature = `${doc.version}:${doc.lineCount}:${skip.join(',')}`;
      if (shown.get(key) === signature) continue;
      shown.set(key, signature);
      const ranges: vscode.Range[] = [];
      const end = Math.min((chunk + 1) * CHUNK, doc.lineCount);
      for (let line = chunk * CHUNK; line < end; line++) {
        if (!badged.has(line)) ranges.push(new vscode.Range(line, 0, line, 0));
      }
      editor.setDecorations(this.type(key, width), ranges);
    }
    for (const key of [...shown.keys()]) {
      if (wanted.has(key)) continue;
      shown.delete(key);
      const type = this.types.get(key);
      if (type) editor.setDecorations(type, []);
    }
  }

  private type(key: string, width: string): vscode.TextEditorDecorationType {
    let type = this.types.get(key);
    if (!type) {
      type = vscode.window.createTextEditorDecorationType({
        before: { contentText: BLANK, width },
      });
      this.types.set(key, type);
    }
    return type;
  }

  dispose(): void {
    for (const type of this.types.values()) type.dispose();
  }
}
