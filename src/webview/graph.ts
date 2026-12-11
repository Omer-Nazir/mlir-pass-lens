import ELK from 'elkjs/lib/elk.bundled.js';
import type { GraphModel } from '../core/graph/graphModel';
import { type FromWebview, parseToWebview } from '../core/graph/graphMessages';
import { type Layout, layoutGraph } from './layout';
import { themeKind } from './nodeColors';
import { PanZoom } from './panZoom';
import { arrowMarker, drawScene, type Metrics, nodeSize, SVG_NS } from './scene';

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
const panZoom = new PanZoom(svg, layer);

let shown: { model: GraphModel; layout: Layout } | undefined;
/** Only the newest model is drawn: an older layout finishing late is dropped. */
let latest = 0;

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

async function show(model: GraphModel): Promise<void> {
  const request = ++latest;
  const metrics = editorMetrics();
  try {
    const layout = await layoutGraph(model, (node) => nodeSize(node, metrics), elk);
    if (request !== latest) return;
    const first = shown === undefined;
    shown = { model, layout };
    drawScene(layer, model, layout, theme(), metrics);
    status.textContent = '';
    if (first) panZoom.fit(layout);
  } catch (error) {
    if (request !== latest) return;
    status.textContent = `Graph layout failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = parseToWebview(event.data);
  if (message?.type === 'show') void show(message.model);
});

// Producer and consumer colours are computed per theme kind, not CSS variables: redraw on a switch.
new MutationObserver(() => {
  if (shown) drawScene(layer, shown.model, shown.layout, theme(), editorMetrics());
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

api.postMessage({ type: 'ready' });
