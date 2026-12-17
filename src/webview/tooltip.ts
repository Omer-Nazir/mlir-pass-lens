/** Room between the pointer and the tooltip, and the window's edges. */
const OFFSET = 14;

/** A hover tooltip in the editor hover's colours; plain text, never markup. */
export class Tooltip {
  private readonly element = document.createElement('div');

  constructor(parent: HTMLElement) {
    this.element.id = 'tooltip';
    parent.append(this.element);
  }

  show(text: string, x: number, y: number): void {
    const el = this.element;
    if (el.textContent !== text) el.textContent = text;
    showAt(el, x, y);
  }

  hide(): void {
    this.element.style.display = 'none';
  }
}

/** Shows a fixed element below right of the pointer, flipped where it would leave the window. */
export function showAt(el: HTMLElement, x: number, y: number): void {
  el.style.display = 'block';
  const { offsetWidth: width, offsetHeight: height } = el;
  const left = x + OFFSET + width > window.innerWidth ? x - OFFSET - width : x + OFFSET;
  const top = y + OFFSET + height > window.innerHeight ? y - OFFSET - height : y + OFFSET;
  el.style.left = `${Math.max(left, 0)}px`;
  el.style.top = `${Math.max(top, 0)}px`;
}
