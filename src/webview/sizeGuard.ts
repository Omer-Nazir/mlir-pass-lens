/** The warning shown instead of a graph too large to lay out quickly, with a way to draw it anyway. */
export class SizeGuard {
  private readonly element = document.createElement('div');
  private readonly text = document.createElement('p');
  private nodes = 0;

  constructor(parent: HTMLElement, onDrawAnyway: (nodes: number) => void) {
    this.element.id = 'size-guard';
    const button = document.createElement('button');
    button.textContent = 'Draw anyway';
    button.addEventListener('click', () => {
      this.hide();
      onDrawAnyway(this.nodes);
    });
    this.element.append(this.text, button);
    parent.append(this.element);
  }

  show(nodes: number, limit: number): void {
    this.nodes = nodes;
    const count = (n: number) => n.toLocaleString('en-US');
    this.text.textContent =
      `This graph has ${count(nodes)} nodes, more than ${count(limit)}. ` +
      'Laying it out may take a few seconds, during which this panel does not respond.';
    this.element.style.display = 'block';
  }

  hide(): void {
    this.element.style.display = 'none';
  }
}
