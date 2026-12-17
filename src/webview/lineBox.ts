import type { DetailRow } from './lineDetails';
import { showAt } from './tooltip';

/**
 * The box a double-clicked line opens at the pointer, in the editor hover's
 * colours: what the line links. Plain text, never markup. It stays while the
 * pointer moves on; the page closes it.
 */
export class LineBox {
  private readonly element = document.createElement('div');

  constructor(parent: HTMLElement) {
    this.element.id = 'line-box';
    parent.append(this.element);
  }

  show(rows: readonly DetailRow[], x: number, y: number): void {
    this.element.replaceChildren(
      ...rows.map((row) => {
        const line = document.createElement('div');
        line.className = row.kind;
        line.textContent = row.text;
        return line;
      }),
    );
    showAt(this.element, x, y);
  }

  hide(): void {
    this.element.style.display = 'none';
  }
}
