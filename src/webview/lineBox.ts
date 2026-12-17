import type { Point } from './layout';
import { lineBoxLayout } from './lineBoxLayout';
import type { DetailRow } from './lineDetails';
import { SVG_NS } from './scene';
import type { Metrics } from './sizes';
import { showAt } from './tooltip';

/**
 * The box a double-clicked line opens at the pointer, in the editor hover's
 * colours: what the line links. Plain text, never markup. It stays while the
 * pointer moves on; the page closes it.
 */
export class LineBox {
  private readonly element = document.createElement('div');
  private rows: readonly DetailRow[] = [];

  constructor(parent: HTMLElement) {
    this.element.id = 'line-box';
    parent.append(this.element);
  }

  show(rows: readonly DetailRow[], x: number, y: number): void {
    this.rows = rows;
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

  /**
   * The box as shapes in the drawing, for an export to show it where it is
   * shown: `toDrawing` takes a point of the window to the drawing's. Nothing while it is closed.
   */
  shape(
    toDrawing: (point: Point) => Point | undefined,
    metrics: Metrics,
  ):
    | { shape: SVGGElement; box: { x: number; y: number; width: number; height: number } }
    | undefined {
    if (this.element.style.display !== 'block') return undefined;
    const { left, top } = this.element.getBoundingClientRect();
    const at = toDrawing({ x: left, y: top });
    if (!at) return undefined;
    const { box, rows } = lineBoxLayout(this.rows, at, metrics);
    const shape = document.createElementNS(SVG_NS, 'g');
    const frame = document.createElementNS(SVG_NS, 'rect');
    for (const [name, value] of Object.entries({ ...box, rx: 3 }))
      frame.setAttribute(name, String(value));
    frame.setAttribute('class', 'line-box-frame');
    shape.append(frame);
    for (const row of rows) {
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(row.x));
      text.setAttribute('y', String(row.y));
      text.setAttribute('dominant-baseline', 'central');
      text.setAttribute('class', `line-box-text ${row.kind}`);
      // Text content, never markup: names come from the IR.
      text.textContent = row.text;
      shape.append(text);
    }
    return { shape, box };
  }
}
