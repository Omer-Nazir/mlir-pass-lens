import { type CodeHint, type CodePiece, withHints } from '../core/graph/codeHints';
import type { CodeColors } from '../core/graph/graphMessages';
import type { NodeCode } from '../core/graph/nodeCode';
import type { StyledText } from '../core/highlight/styledText';
import type { TokenStyle } from '../core/highlight/tokenColors';

/** A node's code below the graph, with the alias definitions it names; × closes it. */
export class CodePanel {
  private readonly root = document.createElement('div');
  private readonly title = document.createElement('span');
  private readonly wrap = document.createElement('button');
  private readonly body = document.createElement('div');
  private readonly code = document.createElement('pre');
  private readonly more = document.createElement('div');
  private readonly aliases = document.createElement('pre');
  private shown: NodeCode | undefined;

  /** `onWrap`: the user turned wrapping on or off. */
  constructor(parent: HTMLElement, wrapped: boolean, onWrap: (wrapped: boolean) => void) {
    this.root.id = 'code-panel';
    const header = document.createElement('div');
    header.className = 'header';
    this.title.className = 'title';
    this.wrap.textContent = 'Wrap';
    this.wrap.title = 'Wrap long lines';
    this.wrap.addEventListener('click', () => {
      const on = !this.root.classList.contains('wrap');
      this.keepingPlace(() => this.setWrap(on));
      onWrap(on);
    });
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '×';
    close.title = 'Close';
    close.addEventListener('click', () => this.hide());
    header.append(this.title, this.wrap, close);
    this.body.className = 'body';
    this.code.className = 'code';
    this.more.className = 'more';
    this.aliases.className = 'aliases';
    this.body.append(this.code, this.more, this.aliases);
    this.root.append(header, this.body);
    this.setWrap(wrapped);
    parent.append(this.root);
  }

  /** The node whose code is shown, if any. */
  get id(): string | undefined {
    return this.shown?.id;
  }

  /** `title`: the node's label, as its box shows it; `colors`: none without an MLIR grammar. */
  show(code: NodeCode, title: string, colors?: CodeColors): void {
    this.shown = code;
    // Text content, never markup: the code comes from the IR.
    this.title.textContent = title;
    this.paint(code, colors);
    this.more.textContent =
      code.omitted > 0 ? `… ${code.omitted.toLocaleString('en-US')} more lines` : '';
    this.more.hidden = code.omitted === 0;
    this.aliases.hidden = code.aliases === '';
    this.root.classList.add('open');
    this.body.scrollTop = 0;
  }

  /** New colours for the node's code, if it still shows. */
  recolor(id: string, colors: CodeColors): void {
    if (this.shown && id === this.shown.id) this.paint(this.shown, colors);
  }

  private paint(code: NodeCode, colors?: CodeColors): void {
    this.code.replaceChildren(...lineElements(colors?.code ?? plain(code.code), code.hints));
    this.aliases.replaceChildren(...lineElements(colors?.aliases ?? plain(code.aliases), []));
  }

  private setWrap(on: boolean): void {
    this.root.classList.toggle('wrap', on);
    this.wrap.setAttribute('aria-pressed', String(on));
  }

  /** Runs a change to the lines' heights, then scrolls the line that was at the top back there. */
  private keepingPlace(change: () => void): void {
    const top = this.body.getBoundingClientRect().top;
    const first = [...this.body.querySelectorAll('.line')].find(
      (line) => line.getBoundingClientRect().bottom > top,
    );
    const before = first?.getBoundingClientRect().top ?? 0;
    const scrolled = this.body.scrollTop > 0;
    change();
    if (first && scrolled) this.body.scrollTop += first.getBoundingClientRect().top - before;
  }

  hide(): void {
    this.shown = undefined;
    this.root.classList.remove('open');
  }
}

function plain(text: string): StyledText {
  return { lines: text.split('\n').map((line) => [{ text: line }]), styles: [] };
}

/**
 * An element for each line, which a wrapped line needs to indent its further
 * rows. Its newline is in it, so the elements' text is the code's.
 */
function lineElements({ lines, styles }: StyledText, hints: readonly CodeHint[]): Node[] {
  return withHints(lines, hints).map((pieces, i) => {
    const line = document.createElement('span');
    line.className = 'line';
    const text = lines[i]!.map((run) => run.text).join('');
    line.style.setProperty('--indent', String(text.length - text.trimStart().length));
    line.append(...pieces.map((piece) => pieceNode(piece, styles)));
    if (i < lines.length - 1) line.append('\n');
    return line;
  });
}

/** The text is set as text, never markup. */
function pieceNode(piece: CodePiece, styles: readonly TokenStyle[]): Node {
  const span = document.createElement('span');
  if ('hint' in piece) {
    // The stylesheet draws it: generated content can't be selected or copied.
    span.className = 'hint';
    span.dataset['hint'] = piece.hint;
    return span;
  }
  const style = piece.style === undefined ? undefined : styles[piece.style];
  if (!style) return document.createTextNode(piece.text);
  span.textContent = piece.text;
  if (style.foreground) span.style.color = style.foreground;
  if (style.bold) span.style.fontWeight = 'bold';
  if (style.italic) span.style.fontStyle = 'italic';
  const lines = [style.underline && 'underline', style.strikethrough && 'line-through'];
  span.style.textDecoration = lines.filter(Boolean).join(' ');
  return span;
}
