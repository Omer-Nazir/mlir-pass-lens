import type { FromWebview } from '../core/graph/graphMessages';
import type { CenterOn, MenuEntry } from './nodeActions';

/** A node's menu at the pointer, in the editor menu's colours; any choice or outside click closes it. */
export class NodeMenu {
  private readonly element = document.createElement('div');

  constructor(
    parent: HTMLElement,
    private readonly choose: (message: FromWebview | CenterOn) => void,
  ) {
    this.element.id = 'node-menu';
    this.element.setAttribute('role', 'menu');
    parent.append(this.element);
    // Capture: the graph's own handlers (pan, click) must not see the click that closes the menu.
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (this.open && !(e.target instanceof Node && this.element.contains(e.target))) {
          this.hide();
          e.stopPropagation();
        }
      },
      true,
    );
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.hide();
    });
    window.addEventListener('blur', () => this.hide());
  }

  get open(): boolean {
    return this.element.style.display === 'block';
  }

  show(entries: MenuEntry[], x: number, y: number): void {
    if (entries.length === 0) return;
    this.element.replaceChildren(
      ...entries.map((entry) => {
        if (entry.kind === 'action') return this.button(entry.label, entry.message, 'item');
        const row = document.createElement('div');
        row.className = 'levels';
        const label = document.createElement('span');
        label.textContent = entry.label;
        row.append(label, ...entry.choices.map((c) => this.button(c.label, c.message, 'level')));
        return row;
      }),
    );
    const el = this.element;
    el.style.display = 'block';
    // At the pointer, moved back inside the window where it would leave it.
    el.style.left = `${Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth))}px`;
    el.style.top = `${Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight))}px`;
    el.querySelector('button')?.focus();
  }

  hide(): void {
    this.element.style.display = 'none';
  }

  private button(
    label: string,
    message: FromWebview | CenterOn,
    className: string,
  ): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = className;
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', () => {
      this.hide();
      this.choose(message);
    });
    return button;
  }
}
