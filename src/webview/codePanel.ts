import type { CodeColors } from '../core/graph/graphMessages';
import type { NodeCode } from '../core/graph/nodeCode';
import type { StyledText } from '../core/highlight/styledText';

/** A node's code below the graph, with the alias definitions it names; × closes it. */
export class CodePanel {
  private readonly root = document.createElement('div');
  private readonly title = document.createElement('span');
  private readonly code = document.createElement('pre');
  private readonly more = document.createElement('div');
  private readonly aliases = document.createElement('pre');
  private shown: string | undefined;

  constructor(parent: HTMLElement) {
    this.root.id = 'code-panel';
    const header = document.createElement('div');
    header.className = 'header';
    const close = document.createElement('button');
    close.textContent = '×';
    close.title = 'Close';
    close.addEventListener('click', () => this.hide());
    header.append(this.title, close);
    this.code.className = 'code';
    this.more.className = 'more';
    this.aliases.className = 'aliases';
    this.root.append(header, this.code, this.more, this.aliases);
    parent.append(this.root);
  }

  /** The node whose code is shown, if any. */
  get id(): string | undefined {
    return this.shown;
  }

  /** `title`: the node's label, as its box shows it; `colors`: none without an MLIR grammar. */
  show(code: NodeCode, title: string, colors?: CodeColors): void {
    this.shown = code.id;
    // Text content, never markup: the code comes from the IR.
    this.title.textContent = title;
    this.paint(code.code, code.aliases, colors);
    this.more.textContent =
      code.omitted > 0 ? `… ${code.omitted.toLocaleString('en-US')} more lines` : '';
    this.more.hidden = code.omitted === 0;
    this.aliases.hidden = code.aliases === '';
    this.root.classList.add('open');
    this.root.scrollTop = 0;
  }

  /** New colours for the node's code, if it still shows. */
  recolor(id: string, colors: CodeColors): void {
    if (id === this.shown) this.paint(undefined, undefined, colors);
  }

  /** The code and aliases as text, or in colour; colours alone keep the text they colour. */
  private paint(code: string | undefined, aliases: string | undefined, colors?: CodeColors): void {
    if (colors) {
      this.code.replaceChildren(...spans(colors.code));
      this.aliases.replaceChildren(...spans(colors.aliases));
    } else {
      if (code !== undefined) this.code.textContent = code;
      if (aliases !== undefined) this.aliases.textContent = aliases;
    }
  }

  hide(): void {
    this.shown = undefined;
    this.root.classList.remove('open');
  }
}

/** Each run as a span in its style, lines joined by newlines; the text is set as text, never markup. */
function spans(styled: StyledText): Node[] {
  const out: Node[] = [];
  styled.lines.forEach((runs, i) => {
    if (i > 0) out.push(document.createTextNode('\n'));
    for (const run of runs) {
      const style = run.style === undefined ? undefined : styled.styles[run.style];
      if (!style) {
        out.push(document.createTextNode(run.text));
        continue;
      }
      const span = document.createElement('span');
      span.textContent = run.text;
      if (style.foreground) span.style.color = style.foreground;
      if (style.bold) span.style.fontWeight = 'bold';
      if (style.italic) span.style.fontStyle = 'italic';
      const lines = [style.underline && 'underline', style.strikethrough && 'line-through'];
      span.style.textDecoration = lines.filter(Boolean).join(' ');
      out.push(span);
    }
  });
  return out;
}
