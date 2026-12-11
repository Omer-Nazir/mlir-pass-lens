import ELK from 'elkjs/lib/elk.bundled.js';
import type { GraphModel } from '../core/graph/graphModel';
import { type FromWebview, parseToWebview } from '../core/graph/graphMessages';
import { exportSvg } from './exportSvg';
import { type Box, type Layout, layoutGraph } from './layout';
import { themeKind } from './nodeColors';
import { PanZoom } from './panZoom';
import { arrowMarker, drawScene, type Metrics, nodeSize, SVG_NS } from './scene';
import { Tooltip } from './tooltip';
import { tooltipText } from './tooltipText';

declare function acquireVsCodeApi(): { postMessage(message: FromWebview): void };

const api = acquireVsCodeApi();
const elk = new ELK();

const svg = document.createElementNS(SVG_NS, 'svg');
svg.id = 'graph';
const defs = document.createElementNS(SVG_NS, 'defs');
defs.append(arrowMarker());
const layer = document.createElementNS(SVG_NS, 'g');
svg.append(defs, layer);
const status = document.createElement('div');
status.id = 'status';
document.body.append(svg, status);
const tooltip = new Tooltip(document.body);
const panZoom = new PanZoom(svg, layer, (x, y) => {
  const id = nodeIdAt(document.elementFromPoint(x, y));
  if (id !== undefined) api.postMessage({ type: 'select', id });
});

let shown: { model: GraphModel; layout: Layout } | undefined;
/** Only the newest model is drawn: an older layout finishing late is dropped. */
let latest = 0;
/** The newest drawing; an export waits for it. */
let drawing: Promise<void> = Promise.resolve();

const theme = () => themeKind([...document.body.classList]);

function editorMetrics(): Metrics {
  const style = getComputedStyle(document.body);
  const size = parseFloat(style.getPropertyValue('--vscode-editor-font-size')) || 13;
  const family = style.getPropertyValue('--vscode-editor-font-family').trim() || 'monospace';
  const context = document.createElement('canvas').getContext('2d');
  if (context) context.font = `${size}px ${family}`;
  return {
    // Without a canvas, a monospace estimate.
    measure: (text) => context?.measureText(text).width ?? text.length * size * 0.6,
    lineHeight: Math.round(size * 1.4),
  };
}

function centre(box: Box): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function show(model: GraphModel): Promise<void> {
  const request = ++latest;
  const metrics = editorMetrics();
  try {
    const layout = await layoutGraph(model, (node) => nodeSize(node, metrics), elk);
    if (request !== latest) return;
    const previous = shown;
    shown = { model, layout };
    drawScene(layer, model, layout, theme(), metrics);
    status.textContent = '';
    if (!previous) {
      panZoom.fit(layout);
      return;
    }
    // A new layout moves everything: the focus stays put on screen, or a new focus is centred.
    const focus = model.nodes.find((n) => n.focus)?.id;
    const before = focus === undefined ? undefined : previous.layout.boxes.get(focus);
    const after = focus === undefined ? undefined : layout.boxes.get(focus);
    if (before && after) panZoom.keep(centre(before), centre(after));
    else if (after) panZoom.centre(centre(after));
  } catch (error) {
    if (request !== latest) return;
    status.textContent = `Graph layout failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** The id of the node an element belongs to, if any. */
function nodeIdAt(target: EventTarget | null): string | undefined {
  const node = target instanceof Element ? target.closest('.node') : null;
  return node instanceof SVGElement ? node.dataset['id'] : undefined;
}

svg.addEventListener('pointermove', (e) => {
  const id = panZoom.dragging ? undefined : nodeIdAt(e.target);
  const node = id === undefined ? undefined : shown?.model.nodes.find((n) => n.id === id);
  if (node) tooltip.show(tooltipText(node), e.clientX, e.clientY);
  else tooltip.hide();
});
svg.addEventListener('pointerleave', () => tooltip.hide());

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = parseToWebview(event.data);
  if (message?.type === 'show') drawing = show(message.model);
  else if (message?.type === 'export') {
    void drawing.then(() => {
      // Nothing drawn (the layout failed): no reply, and the extension says so.
      if (shown) api.postMessage({ type: 'exported', svg: exportSvg(svg, layer, shown.layout) });
    });
  }
});

// Producer and consumer colours are computed per theme kind, not CSS variables: redraw on a switch.
new MutationObserver(() => {
  if (shown) drawScene(layer, shown.model, shown.layout, theme(), editorMetrics());
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

api.postMessage({ type: 'ready' });
