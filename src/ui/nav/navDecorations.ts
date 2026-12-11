import * as vscode from 'vscode';
import type { Role } from '../../core/nav/dataflow';
import type { Badge, ChainTint, LineStyles, Tint } from '../../core/nav/lineStyles';
import { gapSummary } from '../../core/nav/render';
import { tipColumn } from '../../core/nav/tipColumn';
import { levelColors, SHADES, shadeOf } from './levelColors';

const BADGES: Record<Role, string> = { focus: '◆', producer: '▲', consumer: '▼', related: '◇' };
/** A producer or consumer badge whose way is expanded is hollow. */
const EXPANDED_BADGES: Partial<Record<Role, string>> = { producer: '△', consumer: '▽' };
/** The top of a chain (no producers at all) and its bottom (no consumers). */
const CHAIN_END_BADGES: Partial<Record<Role, string>> = { producer: '⊤', consumer: '⊥' };

type Color = string | vscode.ThemeColor;

/** Every tint there is a decoration for: focus, related, and each shade of producers and consumers. */
const TINTS: Tint[] = [
  { role: 'focus', level: undefined },
  { role: 'related', level: undefined },
  ...(['producer', 'consumer'] as const).flatMap((role) =>
    Array.from({ length: SHADES }, (_, i) => ({ role, level: i + 1 })),
  ),
];

function hasLevel(role: Role): role is 'producer' | 'consumer' {
  return role === 'producer' || role === 'consumer';
}

function tintKey(tint: Tint): string {
  return hasLevel(tint.role) ? `${tint.role}:${shadeOf(tint.level)}` : tint.role;
}

/**
 * Options in a tint's colours. Focus and related use theme colours;
 * producers and consumers dull with their level, which theme colours
 * can't express, so they get a light and a dark variant.
 */
function tinted<T extends vscode.ThemableDecorationRenderOptions>(
  tint: Tint,
  make: (background: Color, foreground: Color) => T,
): T | { light: T; dark: T } {
  const { role } = tint;
  if (hasLevel(role)) {
    const shade = shadeOf(tint.level);
    const colors = (theme: 'light' | 'dark') => {
      const c = levelColors(role, shade, theme);
      return make(c.background, c.foreground);
    };
    return { light: colors('light'), dark: colors('dark') };
  }
  return make(
    new vscode.ThemeColor(`mlirPassLens.${role}Background`),
    new vscode.ThemeColor(`mlirPassLens.${role}Foreground`),
  );
}

/** One decoration type per tint. */
class TintTypes implements vscode.Disposable {
  private readonly types: Map<string, vscode.TextEditorDecorationType>;

  constructor(
    make: (background: Color, foreground: Color) => vscode.ThemableDecorationRenderOptions,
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

/** The decoration types of navigation views. None of them is clickable. */
export class NavDecorations implements vscode.Disposable {
  private readonly line = new TintTypes((background) => ({ backgroundColor: background }), {
    isWholeLine: true,
  });
  private readonly argument = new TintTypes((background) => ({ backgroundColor: background }));
  private readonly regionBar = new TintTypes((_, foreground) => ({ borderColor: foreground }), {
    isWholeLine: true,
    borderStyle: 'solid',
    borderWidth: '0 0 0 2px',
  });
  // Drawn in the indentation, taking no width, so the line keeps its own indentation.
  private readonly useSiteMarker = new TintTypes((_, foreground) => ({
    before: { contentText: '↳', color: foreground, width: '2ch', margin: '0 0 0 -2ch' },
  }));
  /** Badges and labels carry their text, so each decoration carries its colours too. */
  private readonly badge = vscode.window.createTextEditorDecorationType({});
  private readonly label = vscode.window.createTextEditorDecorationType({});
  /** The arguments a line declares, badge and name, inline. */
  private readonly tip = vscode.window.createTextEditorDecorationType({});
  /** The empty badge slot on lines without a badge. */
  private readonly blanks = new BlankSlots();
  private readonly trace = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    outline: '1px solid',
    outlineColor: new vscode.ThemeColor('mlirPassLens.traceOutline'),
  });
  private readonly useSiteName = vscode.window.createTextEditorDecorationType({
    textDecoration: 'underline',
  });
  private readonly context = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    opacity: '0.55',
  });
  /** The `⋯ 42 lines` summary after the line a gap folds under. */
  private readonly gapSummary = vscode.window.createTextEditorDecorationType({});

  apply(
    editor: vscode.TextEditor,
    styles: LineStyles,
    gaps: readonly { line: number; end: number }[],
  ): void {
    const doc = editor.document;
    const whole = (line: number) => new vscode.Range(line, 0, line, 0);
    const textStart = (line: number) => {
      const at = line < doc.lineCount ? doc.lineAt(line).firstNonWhitespaceCharacterIndex : 0;
      return new vscode.Range(line, at, line, at);
    };
    this.line.set(
      editor,
      [...styles.roleLines].map(([line, tint]) => [tint, whole(line)]),
    );
    this.regionBar.set(
      editor,
      [...styles.regionBars].map(([line, tint]) => [tint, whole(line)]),
    );
    this.argument.set(
      editor,
      // On a line tinted whole (a signature), the badge alone marks the argument.
      styles.argumentBadges
        .filter((a) => !styles.roleLines.has(a.line))
        .map((a) => [a, new vscode.Range(a.line, a.start, a.line, a.end)]),
    );
    // One marker per line, however many captured names it has.
    const markers = new Map(styles.useSites.map((u) => [u.line, u.role]));
    this.useSiteMarker.set(
      editor,
      [...markers].map(([line, role]) => [{ role, level: undefined }, textStart(line)]),
    );
    const neutral = new vscode.ThemeColor('editorInlayHint.foreground');
    // Each line's badge: its op's, else its closest argument's.
    const column = new Map<number, ChainTint & Partial<Badge>>(styles.argumentSummaries);
    for (const [line, badge] of styles.badges) column.set(line, badge);
    // One slot as wide as the widest badge and a space, on every line, so
    // the badges line up and so does the IR after them.
    const chars = Math.max(...[...column.values()].map((b) => badgeText(b).length), 1) + 1;
    const width = `${chars}ch`;
    const badges: vscode.DecorationOptions[] = [];
    for (const [line, badge] of column) {
      if (line >= doc.lineCount) continue;
      const op = styles.badges.get(line);
      badges.push({
        range: whole(line),
        renderOptions: tinted(badge, (_, color) => ({
          before: {
            contentText: badgeText(badge),
            color,
            width,
            fontWeight: 'bold',
            // The only way to give decoration text a pointer: CSS after `none;`.
            ...(op && clickable(op) && { textDecoration: 'none; cursor: pointer' }),
          },
        })),
      });
    }
    editor.setDecorations(this.badge, badges);
    this.blanks.set(editor, width, new Set(column.keys()));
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
      this.label,
      // Labels are text beside the IR, not part of it: copying gives the original text.
      styles.argumentLabels.map((l) => ({
        range: new vscode.Range(l.line, l.column, l.line, l.column),
        renderOptions: {
          before: { contentText: ` ${l.text}`, color: neutral, fontStyle: 'italic' },
        },
      })),
    );
    editor.setDecorations(
      this.useSiteName,
      styles.useSites.map((u) => new vscode.Range(u.line, u.start, u.line, u.end)),
    );
    editor.setDecorations(this.context, [...styles.context].map(whole));
    editor.setDecorations(this.trace, [...styles.traceLines].map(whole));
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
    for (const types of [this.line, this.argument, this.regionBar, this.useSiteMarker]) {
      types.dispose();
    }
    this.blanks.dispose();
    for (const type of [
      this.badge,
      this.tip,
      this.label,
      this.trace,
      this.useSiteName,
      this.context,
      this.gapSummary,
    ]) {
      type.dispose();
    }
  }
}

/** Whether clicking a badge expands or collapses its op: a producer or consumer with somewhere to go. */
export function clickable(badge: ChainTint): boolean {
  return (badge.role === 'producer' || badge.role === 'consumer') && !badge.chainEnd;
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
      // A no-break space: VS Code draws no decoration for empty text.
      type = vscode.window.createTextEditorDecorationType({
        before: { contentText: '\u00a0', width },
      });
      this.types.set(key, type);
    }
    return type;
  }

  dispose(): void {
    for (const type of this.types.values()) type.dispose();
  }
}

/** `▲2` for a producer two steps from the focus; the focus and related ops have no level. */
function badgeText(tint: ChainTint & Partial<Badge>): string {
  const glyph =
    (tint.chainEnd && CHAIN_END_BADGES[tint.role]) ||
    (tint.expanded && EXPANDED_BADGES[tint.role]) ||
    BADGES[tint.role];
  return glyph + (hasLevel(tint.role) && tint.level !== undefined ? tint.level : '');
}
