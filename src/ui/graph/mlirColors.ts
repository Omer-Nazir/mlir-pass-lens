import * as vscode from 'vscode';
import { DEFAULT_TOKEN_COLORS, type ThemeKind } from '../../core/highlight/defaultTokenColors';
import { type Grammar, parseGrammar } from '../../core/highlight/grammar';
import { highlight } from '../../core/highlight/highlight';
import { parseJsonc } from '../../core/highlight/jsonc';
import type { StyledText } from '../../core/highlight/styledText';
import { customizationRules } from '../../core/highlight/tokenColorCustomizations';
import type { TokenColorRule } from '../../core/highlight/tokenColors';
import { parseThemeFile } from '../../core/highlight/themeFile';
import { isRecord } from '../../core/typeGuards';

/** A theme including another that includes the first would otherwise be read forever. */
const MAX_INCLUDES = 10;

/**
 * Colours MLIR as the editor does: with the grammar an installed language
 * extension contributes for `mlir`, and the active colour theme's token
 * colours. Without such a grammar there is nothing to colour with.
 */
export class MlirColors implements vscode.Disposable {
  private grammar: Promise<Grammar | undefined> | undefined;
  private rules: Promise<TokenColorRule[]> | undefined;
  private readonly changed = new vscode.EventEmitter<void>();
  /** The theme, its token colour settings or the installed grammars changed. */
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[];

  constructor() {
    this.disposables = [
      this.changed,
      vscode.window.onDidChangeActiveColorTheme(() => this.forgetTheme()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration('editor.tokenColorCustomizations') ||
          e.affectsConfiguration('workbench.colorTheme')
        )
          this.forgetTheme();
      }),
      vscode.extensions.onDidChange(() => {
        this.grammar = undefined;
        this.forgetTheme();
      }),
    ];
  }

  /** `text` in runs of the theme's colours, or undefined when no MLIR grammar is installed. */
  async highlight(text: string): Promise<StyledText | undefined> {
    this.grammar ??= loadGrammar();
    this.rules ??= loadRules();
    const [grammar, rules] = await Promise.all([this.grammar, this.rules]);
    return grammar && highlight(grammar, rules, text);
  }

  private forgetTheme(): void {
    this.rules = undefined;
    this.changed.fire();
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** The first `mlir` grammar an extension contributes; a broken one counts as none. */
async function loadGrammar(): Promise<Grammar | undefined> {
  for (const extension of vscode.extensions.all) {
    for (const entry of contributions(extension, 'grammars')) {
      if (entry['language'] !== 'mlir' || typeof entry['path'] !== 'string') continue;
      const text = await readText(vscode.Uri.joinPath(extension.extensionUri, entry['path']));
      const grammar = text === undefined ? undefined : parseGrammar(parseJsonc(text));
      if (grammar) return grammar;
    }
  }
  return undefined;
}

/**
 * The active theme's token colour rules, then the user's customizations. A
 * theme whose files cannot be read (in a remote window, themes are installed
 * on the local side) is coloured as VS Code's default theme of its kind.
 */
async function loadRules(): Promise<TokenColorRule[]> {
  const kind = themeKind(vscode.window.activeColorTheme.kind);
  const id = activeThemeId(kind);
  const theme = (id !== undefined && (await themeRules(id))) || DEFAULT_TOKEN_COLORS[kind];
  const custom = vscode.workspace
    .getConfiguration('editor')
    .get<unknown>('tokenColorCustomizations');
  return [...theme, ...customizationRules(custom, id ?? '')];
}

function themeKind(kind: vscode.ColorThemeKind): ThemeKind {
  switch (kind) {
    case vscode.ColorThemeKind.Light:
      return 'light';
    case vscode.ColorThemeKind.HighContrast:
      return 'highContrast';
    case vscode.ColorThemeKind.HighContrastLight:
      return 'highContrastLight';
    default:
      return 'dark';
  }
}

/** The theme setting in force: with the theme following the system, the preferred one of its kind. */
function activeThemeId(kind: ThemeKind): string | undefined {
  const workbench = vscode.workspace.getConfiguration('workbench');
  const window = vscode.workspace.getConfiguration('window');
  const preferred: Record<ThemeKind, string> = {
    dark: 'preferredDarkColorTheme',
    light: 'preferredLightColorTheme',
    highContrast: 'preferredHighContrastColorTheme',
    highContrastLight: 'preferredHighContrastLightColorTheme',
  };
  const id =
    window.get<boolean>('autoDetectColorScheme') === true ||
    (kind.startsWith('highContrast') && window.get<boolean>('autoDetectHighContrast') === true)
      ? workbench.get<unknown>(preferred[kind])
      : workbench.get<unknown>('colorTheme');
  return typeof id === 'string' && id !== '' ? id : undefined;
}

/** The rules of the installed theme `id`, its includes first; undefined when it cannot be read. */
async function themeRules(id: string): Promise<TokenColorRule[] | undefined> {
  for (const extension of vscode.extensions.all) {
    for (const entry of contributions(extension, 'themes')) {
      if ((entry['id'] ?? entry['label']) !== id || typeof entry['path'] !== 'string') continue;
      return readTheme(vscode.Uri.joinPath(extension.extensionUri, entry['path']), MAX_INCLUDES);
    }
  }
  return undefined;
}

async function readTheme(uri: vscode.Uri, depth: number): Promise<TokenColorRule[] | undefined> {
  const text = depth > 0 ? await readText(uri) : undefined;
  const file = text === undefined ? undefined : parseThemeFile(text);
  // Token colours in a .tmTheme file are not read: such a theme gets the default colours.
  if (!file || file.tokenColorsFile !== undefined) return undefined;
  if (file.include === undefined) return file.rules;
  const base = await readTheme(vscode.Uri.joinPath(uri, '..', file.include), depth - 1);
  return base && [...base, ...file.rules];
}

function contributions(
  extension: vscode.Extension<unknown>,
  point: string,
): Record<string, unknown>[] {
  const json: unknown = extension.packageJSON;
  const contributes = isRecord(json) ? json['contributes'] : undefined;
  const list = isRecord(contributes) ? contributes[point] : undefined;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

async function readText(uri: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}
