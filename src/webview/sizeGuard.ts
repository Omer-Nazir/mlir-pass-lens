/** The warning shown instead of a graph too large to lay out quickly, with ways to draw it anyway or only its focus. */
export class SizeGuard {
  private readonly element = document.createElement('div');
  private readonly text = document.createElement('p');
  private readonly onlyFocus = document.createElement('button');
  private nodes = 0;

  constructor(parent: HTMLElement, onDrawAnyway: (nodes: number) => void, onOnlyFocus: () => void) {
    this.element.id = 'size-guard';
    const button = document.createElement('button');
    button.textContent = 'Draw anyway';
    button.addEventListener('click', () => {
      this.hide();
      onDrawAnyway(this.nodes);
    });
    this.onlyFocus.textContent = 'Show Only Focus';
    this.onlyFocus.addEventListener('click', onOnlyFocus);
    this.element.append(this.text, button, this.onlyFocus);
    parent.append(this.element);
  }

  show(nodes: number, limit: number, hasFocus: boolean): void {
    this.nodes = nodes;
    const count = (n: number) => n.toLocaleString('en-US');
    this.text.textContent =
      `This graph has ${count(nodes)} nodes, more than ${count(limit)}. ` +
      'Laying it out may take a few seconds, during which this panel does not respond.';
    this.onlyFocus.hidden = !hasFocus;
    this.element.style.display = 'block';
  }

  hide(): void {
    this.element.style.display = 'none';
  }
}
