import * as vscode from 'vscode';
import type { Role } from '../../core/nav/dataflow';
import { badgeColumn } from '../../core/nav/badgeColumn';
import type { Badge, ChainTint, LineStyles, Tint } from '../../core/nav/lineStyles';
import { gapSummary } from '../../core/nav/render';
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
    const badge = (
      tint: ChainTint & Partial<Badge>,
      range: vscode.Range,
      gap: string,
      clickable = false,
    ): vscode.DecorationOptions => ({
      range,
      renderOptions: tinted(tint, (_, color) => ({
        before: {
          contentText: badgeText(tint) + gap,
          color,
          fontWeight: 'bold',
          // The only way to give decoration text a pointer: CSS after `none;`.
          ...(clickable && { textDecoration: 'none; cursor: pointer' }),
        },
      })),
    });
    // On an op's line, in the indentation (the space after it is the gap).
    const opBadge = ([line, tint]: [number, Badge]) => {
      const column = line < doc.lineCount ? badgeColumn(doc.lineAt(line).text) : undefined;
      return column === undefined
        ? badge(tint, textStart(line), ' ')
        : badge(tint, new vscode.Range(line, column, line, column), '', clickable(tint));
    };
    editor.setDecorations(this.badge, [
      ...[...styles.badges].map(opBadge),
      ...styles.argumentBadges.map((a) =>
        badge(a, new vscode.Range(a.line, a.start, a.line, a.start), ''),
      ),
    ]);
    const neutral = new vscode.ThemeColor('editorInlayHint.foreground');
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
    for (const type of [
      this.badge,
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

/** `▲2` for a producer two steps from the focus; the focus and related ops have no level. */
/** Whether clicking a badge expands or collapses its op: a producer or consumer with somewhere to go. */
export function clickable(badge: ChainTint): boolean {
  return (badge.role === 'producer' || badge.role === 'consumer') && !badge.chainEnd;
}

function badgeText(tint: ChainTint & Partial<Badge>): string {
  const glyph =
    (tint.chainEnd && CHAIN_END_BADGES[tint.role]) ||
    (tint.expanded && EXPANDED_BADGES[tint.role]) ||
    BADGES[tint.role];
  return glyph + (hasLevel(tint.role) && tint.level !== undefined ? tint.level : '');
}
