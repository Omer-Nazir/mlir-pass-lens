import * as vscode from 'vscode';
import type { Role } from '../../core/nav/dataflow';
import type { DownState, LineStyles, UpState } from '../../core/nav/lineStyles';
import { gapSummary } from '../../core/nav/render';

const ROLES: Role[] = ['focus', 'producer', 'consumer', 'related'];
const BADGES: Record<Role, string> = { focus: '◆', producer: '▲', consumer: '▼', related: '◇' };

const background = (role: Role) => new vscode.ThemeColor(`mlirPassLens.${role}Background`);
const foreground = (role: Role) => new vscode.ThemeColor(`mlirPassLens.${role}Foreground`);

/** The decoration types of navigation views. None of them is clickable. */
export class NavDecorations implements vscode.Disposable {
  private readonly line = perRole((role) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: background(role),
    }),
  );
  private readonly badge = perRole((role) =>
    vscode.window.createTextEditorDecorationType({
      before: { contentText: `${BADGES[role]} `, color: foreground(role), fontWeight: 'bold' },
    }),
  );
  private readonly argument = perRole((role) =>
    vscode.window.createTextEditorDecorationType({
      backgroundColor: background(role),
      before: { contentText: BADGES[role], color: foreground(role), fontWeight: 'bold' },
    }),
  );
  private readonly regionBar = perRole((role) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      borderStyle: 'solid',
      borderWidth: '0 0 0 2px',
      borderColor: foreground(role),
    }),
  );
  private readonly useSiteMarker = perRole((role) =>
    vscode.window.createTextEditorDecorationType({
      before: { contentText: '↳ ', color: foreground(role) },
    }),
  );
  private readonly useSiteName = vscode.window.createTextEditorDecorationType({
    textDecoration: 'underline',
  });
  private readonly context = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    opacity: '0.55',
  });
  private readonly labelNeutral = labelType(new vscode.ThemeColor('editorInlayHint.foreground'));
  private readonly label = perRole((role) => labelType(foreground(role)));
  private readonly trace = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    outline: '1px solid',
    outlineColor: new vscode.ThemeColor('mlirPassLens.traceOutline'),
  });
  private readonly gutter = new Map<string, vscode.TextEditorDecorationType>();
  /** The `⋯ 42 lines` summary after the line a gap folds under. */
  private readonly gapSummary = vscode.window.createTextEditorDecorationType({
    after: { color: new vscode.ThemeColor('editorInlayHint.foreground'), margin: '0 0 0 1em' },
  });

  constructor(private readonly media: vscode.Uri) {}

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
    for (const role of ROLES) {
      const pick = (map: Map<number, Role>) =>
        [...map].filter(([, r]) => r === role).map(([l]) => l);
      editor.setDecorations(this.line.get(role)!, pick(styles.roleLines).map(whole));
      editor.setDecorations(this.badge.get(role)!, pick(styles.badges).map(textStart));
      editor.setDecorations(this.regionBar.get(role)!, pick(styles.regionBars).map(whole));
      editor.setDecorations(
        this.argument.get(role)!,
        styles.argumentBadges
          .filter((a) => a.role === role)
          .map((a) => new vscode.Range(a.line, a.start, a.line, a.end)),
      );
      editor.setDecorations(
        this.useSiteMarker.get(role)!,
        // One marker per line, however many captured names it has.
        [...new Set(styles.useSites.filter((u) => u.role === role).map((u) => u.line))].map(
          textStart,
        ),
      );
    }
    const labelsOf = (role: Role | undefined) =>
      styles.argumentLabels
        .filter((l) => l.role === role)
        .map((l) => ({
          range: new vscode.Range(l.line, l.column, l.line, l.column),
          renderOptions: { before: { contentText: ` ${l.text}` } },
        }));
    editor.setDecorations(this.labelNeutral, labelsOf(undefined));
    for (const role of ROLES) editor.setDecorations(this.label.get(role)!, labelsOf(role));
    editor.setDecorations(
      this.useSiteName,
      styles.useSites.map((u) => new vscode.Range(u.line, u.start, u.line, u.end)),
    );
    editor.setDecorations(this.context, [...styles.context].map(whole));
    editor.setDecorations(this.trace, [...styles.traceLines].map(whole));
    this.applyGapSummaries(editor, gaps);

    const byIcon = new Map<string, vscode.Range[]>();
    for (const [line, state] of styles.gutter) {
      if (state.up === 'none' && state.down === 'none') continue;
      const icon = `up-${state.up}-down-${state.down}`;
      const list = byIcon.get(icon) ?? [];
      list.push(whole(line));
      byIcon.set(icon, list);
    }
    for (const icon of gutterIcons()) {
      editor.setDecorations(this.gutterType(icon), byIcon.get(icon) ?? []);
    }
  }

  /** Puts the `⋯ 42 lines` summary on the given (folded) gaps only. */
  applyGapSummaries(
    editor: vscode.TextEditor,
    gaps: readonly { line: number; end: number }[],
  ): void {
    const doc = editor.document;
    editor.setDecorations(
      this.gapSummary,
      gaps.map((g) => {
        const end =
          g.line < doc.lineCount ? doc.lineAt(g.line).range.end : new vscode.Position(g.line, 0);
        return {
          range: new vscode.Range(end, end),
          renderOptions: { after: { contentText: gapSummary(g.end - g.line) } },
        };
      }),
    );
  }

  private gutterType(icon: string): vscode.TextEditorDecorationType {
    let type = this.gutter.get(icon);
    if (!type) {
      type = vscode.window.createTextEditorDecorationType({
        gutterIconPath: vscode.Uri.joinPath(this.media, 'gutter', `${icon}.svg`),
        gutterIconSize: 'contain',
      });
      this.gutter.set(icon, type);
    }
    return type;
  }

  dispose(): void {
    this.labelNeutral.dispose();
    this.trace.dispose();
    this.gapSummary.dispose();
    for (const map of [
      this.line,
      this.badge,
      this.argument,
      this.regionBar,
      this.useSiteMarker,
      this.label,
    ]) {
      for (const type of map.values()) type.dispose();
    }
    this.useSiteName.dispose();
    this.context.dispose();
    for (const type of this.gutter.values()) type.dispose();
  }
}

function perRole(
  make: (role: Role) => vscode.TextEditorDecorationType,
): Map<Role, vscode.TextEditorDecorationType> {
  return new Map(ROLES.map((role) => [role, make(role)]));
}

/** Labels are text beside the IR, not part of it: copying gives the original text. */
function labelType(color: vscode.ThemeColor): vscode.TextEditorDecorationType {
  return vscode.window.createTextEditorDecorationType({ before: { color, fontStyle: 'italic' } });
}

function gutterIcons(): string[] {
  const ups: UpState[] = ['none', 'outline', 'partial', 'filled'];
  const downs: DownState[] = ['none', 'outline', 'filled'];
  return ups
    .flatMap((u) => downs.map((d) => `up-${u}-down-${d}`))
    .filter((i) => i !== 'up-none-down-none');
}
