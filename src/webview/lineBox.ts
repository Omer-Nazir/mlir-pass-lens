import type { DetailRow } from './lineDetails';
import { showAt } from './tooltip';

/**
 * The box that shows what a picked line links, at the pointer while it is on
 * the line, in the editor hover's colours. Plain text, never markup.
 */
export class LineBox {
  private readonly element = document.createElement('div');
  private rows: readonly DetailRow[] = [];

  constructor(parent: HTMLElement) {
    this.element.id = 'line-box';
    parent.append(this.element);
  }

  show(rows: readonly DetailRow[], x: number, y: number): void {
    // The pointer moves along the line: only a new line's rows are drawn afresh.
    if (rows !== this.rows) {
      this.rows = rows;
      this.element.replaceChildren(
        ...rows.map((row) => {
          const line = document.createElement('div');
          line.className = row.kind;
          line.textContent = row.text;
          return line;
        }),
      );
    }
    showAt(this.element, x, y);
  }

  hide(): void {
    this.element.style.display = 'none';
  }
}
