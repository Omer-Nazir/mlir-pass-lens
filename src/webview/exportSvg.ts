import { SVG_NS } from './scene';

/** Styles that come from CSS (theme variables, classes) and so must be written into the file. */
const SHAPE_STYLES = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
] as const;
const TEXT_STYLES = ['fill', 'font-family', 'font-size', 'font-style'] as const;
const MARGIN = 16;

/** The exported file's size: the whole graph and a margin around it. */
export function exportedSize(size: { width: number; height: number }): {
  width: number;
  height: number;
} {
  return { width: Math.ceil(size.width + 2 * MARGIN), height: Math.ceil(size.height + 2 * MARGIN) };
}

/**
 * The drawn graph as a standalone SVG file: all of it, not just what the
 * window shows, with every theme colour and font resolved to a value (CSS
 * variables mean nothing outside VS Code), on the editor's background or none.
 */
export function exportSvg(
  svg: SVGSVGElement,
  layer: SVGGElement,
  size: { width: number; height: number },
  transparent: boolean,
): string {
  const copy = document.createElementNS(SVG_NS, 'svg');
  const { width, height } = exportedSize(size);
  copy.setAttribute('xmlns', SVG_NS);
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
  if (!transparent) {
    const background = document.createElementNS(SVG_NS, 'rect');
    background.setAttribute('width', '100%');
    background.setAttribute('height', '100%');
    const color = getComputedStyle(svg).getPropertyValue('--vscode-editor-background');
    background.setAttribute('fill', color.trim());
    copy.append(background);
  }
  for (const part of [svg.querySelector('defs'), layer]) {
    if (!part) continue;
    const clone = resolved(part);
    if (part === layer) clone.setAttribute('transform', `translate(${MARGIN} ${MARGIN})`);
    copy.append(clone);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}\n`;
}

/** A deep copy of an element with computed styles as attributes, and no classes or data. */
function resolved(original: Element): Element {
  const clone = document.createElementNS(SVG_NS, original.localName);
  for (const { name, value } of original.attributes) {
    if (name !== 'class' && name !== 'style' && !name.startsWith('data-')) {
      clone.setAttribute(name, value);
    }
  }
  const style = getComputedStyle(original);
  const names =
    original.localName === 'text'
      ? TEXT_STYLES
      : ['rect', 'path', 'circle'].includes(original.localName)
        ? SHAPE_STYLES
        : [];
  // Off a trace's path. Read only here: elsewhere it is an animation's.
  if (original.classList.contains('faded')) clone.setAttribute('opacity', style.opacity);
  for (const name of names) clone.setAttribute(name, style.getPropertyValue(name));
  for (const child of original.childNodes) {
    // Expand arrows are controls, shown on hover, and a line's wider hit area is unseen: not part of the picture.
    if (child instanceof Element && ['way', 'edge-hit'].some((c) => child.classList.contains(c)))
      continue;
    // Not drawn on screen either, as the outline of a node that isn't marked.
    if (child instanceof Element && getComputedStyle(child).display === 'none') continue;
    if (child instanceof Element) clone.append(resolved(child));
    else if (child.nodeType === Node.TEXT_NODE) clone.append(child.textContent ?? '');
  }
  return clone;
}
