import type { NodeCode } from '../core/graph/nodeCode';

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

  /** `title`: the node's label, as its box shows it. */
  show(code: NodeCode, title: string): void {
    this.shown = code.id;
    // Text content, never markup: the code comes from the IR.
    this.title.textContent = title;
    this.code.textContent = code.code;
    this.more.textContent =
      code.omitted > 0 ? `… ${code.omitted.toLocaleString('en-US')} more lines` : '';
    this.more.hidden = code.omitted === 0;
    this.aliases.textContent = code.aliases;
    this.aliases.hidden = code.aliases === '';
    this.root.classList.add('open');
    this.root.scrollTop = 0;
  }

  hide(): void {
    this.shown = undefined;
    this.root.classList.remove('open');
  }
}
