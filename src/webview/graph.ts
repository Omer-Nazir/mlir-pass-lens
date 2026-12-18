import ELK from 'elkjs/lib/elk.bundled.js';
import type { ContextBox, GraphModel, GraphNode, GroupInfo } from '../core/graph/graphModel';
import type { InsAndOuts } from '../core/graph/operandGroups';
import type { BadgeWay } from '../core/nav/actions';
import {
  type ExportBackground,
  type ExportTarget,
  type FromWebview,
  parseSavedGraph,
  parseToWebview,
  type SavedGraph,
} from '../core/graph/graphMessages';
import { CodePanel } from './codePanel';
import { copyPng } from './copyPng';
import { exportColors } from './exportColors';
import { drawPng, pngBase64 } from './exportPng';
import { exportSvg } from './exportSvg';
import { type BoundName, type Layout, layoutGraph, placeOf, type Point } from './layout';
import { themeKind, type ThemeKind } from './nodeColors';
import { clickKind, Marks } from './marks';
import {
  type CenterOn,
  groupEntries,
  markedEntries,
  menuEntries,
  viewEntries,
} from './nodeActions';
import { NodeMenu } from './nodeMenu';
import { paint } from './paint';
import { LineBox } from './lineBox';
import { type DetailRow, lineDetails } from './lineDetails';
import { paintLine } from './paintLine';
import {
  type LinePick,
  type LineRef,
  lineOfName,
  type PickedLine,
  pickOn,
  togglePick,
  unionOf,
} from './pickedLine';
import { PanZoom } from './panZoom';
import { steadyNode, topmost } from './viewport';
import { groupAt, inRegionOf, regionAt } from './regionAt';
import { cellPlans } from './cells';
import { arrowMarkers, drawScene, SVG_NS } from './scene';
import { junctionNameSize, type Metrics, nodeSize, regionFrame } from './sizes';
import { SizeGuard } from './sizeGuard';
import { Tooltip } from './tooltip';
import { changes } from './redrawChanges';
import { isProbe, neighbourhood, probed, type Selection } from '../core/nav/selection';
import { animate } from './transitions';
import { boundTooltip, contextTooltip, tooltipText, wayTooltip } from './tooltipText';

declare function acquireVsCodeApi(): {
  postMessage(message: FromWebview): void;
  getState(): unknown;
  setState(state: SavedGraph): void;
};

/** How far apart the two clicks of a double-click may be. */
const DOUBLE_CLICK_SLOP = 5;
const MAC = navigator.userAgent.includes('Mac');

const api = acquireVsCodeApi();
const elk = new ELK();
const wrapCode = parseSavedGraph(api.getState())?.wrapCode ?? false;
saveGraph(wrapCode);

/** After a window reload the extension gets this back, and draws the view again. */
function saveGraph(wrap: boolean): void {
  api.setState({ view: document.body.dataset['view'] ?? '', wrapCode: wrap });
}

const svg = document.createElementNS(SVG_NS, 'svg');
svg.id = 'graph';
const defs = document.createElementNS(SVG_NS, 'defs');
defs.append(...arrowMarkers());
const layer = document.createElementNS(SVG_NS, 'g');
svg.append(defs, layer);
const status = document.createElement('div');
status.id = 'status';
document.body.append(svg, status);
const tooltip = new Tooltip(document.body);
const lineBox = new LineBox(document.body);
const guard = new SizeGuard(
  document.body,
  (nodes) => {
    // The model takes a moment to arrive: say what is coming meanwhile.
    setStatus(`Laying out ${nodes.toLocaleString('en-US')} nodes…`);
    api.postMessage({ type: 'drawAnyway' });
  },
  () => api.postMessage({ type: 'view', action: 'showOnlyFocus' }),
);
const menu = new NodeMenu(document.body, (message) => {
  if (message.type === 'center') return center(message.on);
  // Also chosen in the empty space of a node's box.
  if (message.type === 'act') acted = message.id;
  api.postMessage(message);
});
const codePanel = new CodePanel(document.body, wrapCode, saveGraph);
const panZoom = new PanZoom(svg, layer, (e) => {
  const target = document.elementFromPoint(e.clientX, e.clientY);
  const node = nodeAt(target);
  const focus = focusOf(shown?.model);
  tapped = undefined;
  lineTapped = undefined;
  const click = e.button === 0 ? clickKind(e, MAC) : 'plain';
  if (click === 'menu') return;
  if (click === 'mark') {
    if (node) marks.toggle(node);
    return paintMarks();
  }
  acted = node?.id;
  if (e.button === 1) {
    // Focusing the focus again would only drop the trace.
    if (node && node.id !== focus)
      api.postMessage({ type: 'act', id: node.id, action: 'focusHere' });
    return;
  }
  // On a group's chevron, on its node or its box: open or close the group.
  const group = groupToggleAt(target);
  if (group) {
    acted = group.key;
    api.postMessage({ type: 'setGroupOpen', id: group.key, open: !group.open });
    return;
  }
  // A line is no empty space: a double-click on it shows what it links.
  const line = node ? undefined : lineAt(target);
  if (line) {
    lineTapped = { line, x: e.clientX, y: e.clientY };
    return;
  }
  if (!node) {
    // It lets go of the lines double-clicks picked, and does nothing else.
    if (picked) return unpick();
    clearMarks();
    // Looking around in the probed op's own box keeps its colours.
    const at = pointAt(e);
    if (shown && at && selection.id !== undefined && isProbe(selection, focus))
      if (inRegionOf(shown.layout, selection.id, at)) return;
    // Empty space: the colours are about the focus again and a trace is cleared;
    // the view stays where the user put it.
    probe({ id: focus, direct: false });
    if (focus !== undefined && shown?.model.nodes.some((n) => n.traced))
      api.postMessage({ type: 'act', id: focus, action: 'clearTrace' });
    return;
  }
  const on = (selector: string) => target instanceof Element && target.closest(selector) !== null;
  // On the chevron: open or close the region.
  if (on('.region-toggle') && node.region) {
    const action = node.region === 'closed' ? 'openRegion' : 'closeRegion';
    api.postMessage({ type: 'act', id: node.id, action });
    return;
  }
  // On an arrow: expand or collapse that way.
  const way = wayAt(target);
  if (way) {
    api.postMessage({ type: 'toggle', id: node.id, way });
    return;
  }
  clearMarks();
  tapped = { id: node.id, x: e.clientX, y: e.clientY };
  // A closed group is probed at once: the navigation view shows only its first op, and its
  // colours say what the group as a whole stands to.
  if (node.kind === 'group') probe({ id: node.id, direct: false });
  // Without waiting for a second click: a probe changes only colours, which this leaves alone.
  api.postMessage({ type: 'showCode', id: node.id });
});
/** The nodes marked with Ctrl+click. */
const marks = new Marks();
/** The last click, if it was on a node itself and not on its arrows or chevron. */
let tapped: { id: string; x: number; y: number } | undefined;
/** The last click, if it was on a line. */
let lineTapped: { line: LineRef; x: number; y: number } | undefined;
/** The node last clicked or right-clicked: without a focus, it stays where it is when the graph changes. */
let acted: string | undefined;
// On the document: the first click may open the code panel over the node, so the second lands on that.
document.addEventListener('dblclick', (e) => {
  const onLine = lineTapped;
  lineTapped = undefined;
  if (onLine && Math.hypot(e.clientX - onLine.x, e.clientY - onLine.y) <= DOUBLE_CLICK_SLOP)
    return pick(onLine.line);
  const tap = tapped;
  tapped = undefined;
  if (!tap || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > DOUBLE_CLICK_SLOP) return;
  probe(probed(selection, tap.id, focusOf(shown?.model)));
});

let shown: { model: GraphModel; layout: Layout } | undefined;
/** The lines double-clicked, in order, until they are let go: they stand out, and the rest fades. */
let picks: LinePick[] = [];
/** All of them as one, as the drawing is coloured. */
let picked: PickedLine | undefined;
/** What each picked line links, for its box: worked out when the pointer first comes onto it. */
const pickRows = new WeakMap<LinePick, readonly DetailRow[]>();
/** What the colours are about: the focus until another node is probed, here or in the navigation view. */
let selection: Selection = { id: undefined, direct: false };

function focusOf(model: GraphModel | undefined): string | undefined {
  return model?.nodes.find((n) => n.focus)?.id;
}

function select(next: Selection): void {
  selection = next;
  paintAs(theme());
}

/** Probes a node, or goes back to the focus: the navigation view's colours follow. */
function probe(next: Selection): void {
  select(next);
  api.postMessage({ type: 'probe', selection: next });
}

function clearMarks(): void {
  marks.clear();
  paintMarks();
}

/** Outlines the marked nodes; a loop's start, step or end with its value's. */
function paintMarks(): void {
  for (const part of layer.querySelectorAll<SVGGElement>('.node, .bound'))
    part.classList.toggle('marked', marks.has(part.dataset['id'] ?? part.dataset['node'] ?? ''));
}

/** Colours the drawing by the selection, then shows the picked lines over that, in an export too. */
function paintAs(kind: ThemeKind): void {
  if (!shown) return;
  const { model, layout } = shown;
  paint(layer, neighbourhood(model.nodes, model.edges, selection, layout.edges), kind);
  paintLine(layer, picked);
}

/**
 * Makes a line and its ends stand out with those already picked, and the rest
 * fade; a picked line lets go instead. The view, its focus, selection and
 * trace stay as they are.
 */
function pick(line: LineRef): void {
  if (!shown) return;
  const before = picked;
  picks = togglePick(shown.layout, picks, line);
  picked = unionOf(picks);
  if (!picked) return unpickFrom(before);
  lineBox.hide();
  // Over the selection's colours as they are; a line let go needs them painted afresh.
  if (before) paintAs(theme());
  else paintLine(layer, picked);
}

/** Back from a line that was picked, if any. */
function unpickFrom(line: PickedLine | undefined): void {
  if (!line) return;
  lineBox.hide();
  paintAs(theme());
}

/** Lets go of every picked line: back to the colours of the selection. */
function unpick(): void {
  const before = picked;
  picks = [];
  picked = undefined;
  unpickFrom(before);
}
/** Only the newest model is drawn: an older layout finishing late is dropped. */
let latest = 0;
/** The newest drawing; an export waits for it. */
let drawing: Promise<void> = Promise.resolve();

/** Layouts this large take long enough to say so first. */
const SLOW_LAYOUT_NODES = 500;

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

function setStatus(text: string, error = false): void {
  status.textContent = text;
  status.classList.toggle('error', error);
}

/** Center on Focus and Center on Graph: only the drawing moves. */
function center(on: CenterOn['on']): void {
  if (!shown) return;
  const { model, layout } = shown;
  if (on === 'graph') {
    // An open region's box starts above what is in it, and can be as wide as the graph.
    const nodes = model.nodes.filter((n) => !layout.regions.has(n.id));
    panZoom.whole(layout, topmost(nodes.flatMap((n) => layout.boxes.get(n.id) ?? [])));
    return;
  }
  const focus = focusOf(model);
  const place = focus === undefined ? undefined : placeOf(layout, focus);
  if (place) panZoom.centre(place);
}

async function show(model: GraphModel, insAndOuts: InsAndOuts): Promise<void> {
  const request = ++latest;
  guard.hide();
  const metrics = editorMetrics();
  try {
    if (model.nodes.length > SLOW_LAYOUT_NODES) {
      setStatus(`Laying out ${model.nodes.length.toLocaleString('en-US')} nodes…`);
      // The layout holds the page: let the message paint first.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (request !== latest) return;
    }
    const layout = await layoutGraph(
      model,
      (node, loopVariable) => nodeSize(node, metrics, loopVariable),
      elk,
      (node, names, loose) => regionFrame(node, metrics, names, loose),
      (name) => junctionNameSize(name, metrics),
      cellPlans(metrics),
      insAndOuts,
    );
    if (request !== latest) return;
    const previous = shown;
    const viewBefore = panZoom.current;
    shown = { model, layout };
    drawScene(layer, model, layout, metrics);
    marks.keep(model.nodes);
    paintMarks();
    const focus = focusOf(model);
    // What came with the model, unless a node of the old drawing was clicked meanwhile.
    const drawn = model.nodes.some((n) => n.id === selection.id);
    select(drawn ? selection : { id: focus, direct: false });
    // Code of a node no longer drawn would be about nothing on screen.
    if (!model.nodes.some((n) => n.id === codePanel.id)) codePanel.hide();
    setStatus('');
    const after = focus === undefined ? undefined : placeOf(layout, focus);
    if (!previous) {
      panZoom.first(layout, after);
      return;
    }
    // A new layout moves everything: the focus stays put on screen, a new focus is centred, and
    // without one, the node acted on stays put.
    const before = focus === undefined ? undefined : placeOf(previous.layout, focus);
    if (before && after) panZoom.keep(before, after);
    else if (after) panZoom.centre(after);
    else {
      // By its corner, where a region's chevron is: its box grows and shrinks.
      const boxes = previous.layout.boxes;
      // After Unfocus, the node that was the focus.
      const last = acted ?? focusOf(previous.model);
      const steady = steadyNode(boxes, layout.boxes, last, panZoom.middle);
      const [from, to] = steady === undefined ? [] : [boxes.get(steady), layout.boxes.get(steady)];
      if (from && to) panZoom.keep(from, to);
    }
    // What still moved on screen glides there, so the eye can follow it.
    animate(layer, layout, changes(previous.layout, viewBefore, layout, panZoom.current));
  } catch (error) {
    if (request !== latest) return;
    setStatus(
      `Graph layout failed: ${error instanceof Error ? error.message : String(error)}`,
      true,
    );
  }
}

/**
 * The drawing as an SVG file's text. For a theme kind VS Code is not in, the
 * drawing on screen takes its colours while it is copied, and gets its own
 * back before the window paints again.
 */
function svgText(layout: Layout, background: ExportBackground): string {
  const { kind, colors } = exportColors(background, theme());
  for (const [name, value] of Object.entries(colors)) svg.style.setProperty(name, value);
  paintAs(kind);
  try {
    return exportSvg(svg, layer, layout, background === 'transparent');
  } finally {
    for (const name of Object.keys(colors)) svg.style.removeProperty(name);
    paintAs(theme());
  }
}

/** Makes the file asked for, or copies the picture, and tells the extension how it went. */
async function exportAs(target: ExportTarget, background: ExportBackground): Promise<void> {
  // Nothing drawn (the layout failed, or the graph is too large): no reply, and the extension says so.
  if (!shown) return;
  const { layout } = shown;
  try {
    const text = svgText(layout, background);
    let data = '';
    if (target === 'svg') data = text;
    else {
      const canvas = await drawPng(text, layout);
      if (target === 'png') data = pngBase64(canvas);
      else await copyPng(canvas);
    }
    api.postMessage({ type: 'exported', target, background, data });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    api.postMessage({ type: 'exportFailed', target, background, reason });
  }
}

/** The way of the arrow an element belongs to, if any. */
function wayAt(target: EventTarget | null): BadgeWay | undefined {
  const arrow = target instanceof Element ? target.closest('.way') : null;
  const way = arrow instanceof SVGElement ? arrow.dataset['way'] : undefined;
  return way === 'producers' || way === 'consumers' ? way : undefined;
}

/** The group whose chevron an element belongs to, if any. */
function groupToggleAt(target: EventTarget | null): GroupInfo | undefined {
  const element = target instanceof Element ? target.closest('.region-toggle') : null;
  const key = element instanceof SVGElement ? element.dataset['group'] : undefined;
  if (key === undefined || !shown) return undefined;
  const { nodes, boxes } = shown.model;
  return [...nodes, ...boxes].find((n) => n.group?.key === key)?.group;
}

/** The drawn line an element is, or the wider area round it, if any. */
function lineAt(target: EventTarget | null): LineRef | undefined {
  const element = target instanceof Element ? target.closest('[data-line]') : null;
  return element instanceof SVGElement ? lineOfName(element.dataset['line']) : undefined;
}

/** What the picked line under the pointer links, if a drawn line there is part of one. */
function rowsOn(line: LineRef | undefined): readonly DetailRow[] | undefined {
  const on = line && shown && pickOn(shown.layout, picks, line);
  if (!on || !shown) return undefined;
  const rows = pickRows.get(on) ?? lineDetails(shown.model, shown.layout, on.line.edges);
  pickRows.set(on, rows);
  return rows;
}

/** The loop's start, step or end an element names, if any. */
function boundAt(target: EventTarget | null): BoundName | undefined {
  const element = target instanceof Element ? target.closest('.bound') : null;
  const edge = element instanceof SVGElement ? Number(element.dataset['edge']) : undefined;
  return edge === undefined ? undefined : shown?.layout.bounds.find((b) => b.edge === edge);
}

/** The shown node an element belongs to, if any; for a loop's start, step or end, its value's. */
function nodeAt(target: EventTarget | null): GraphNode | undefined {
  const element = target instanceof Element ? target.closest('.node') : null;
  const id = element instanceof SVGElement ? element.dataset['id'] : boundAt(target)?.node;
  return id === undefined ? undefined : shown?.model.nodes.find((n) => n.id === id);
}

/** The box an element is the header of, when its op is no node: it only has a tooltip. */
function contextAt(target: EventTarget | null): ContextBox | undefined {
  const element = target instanceof Element ? target.closest('.context') : null;
  const id = element instanceof SVGElement ? element.dataset['id'] : undefined;
  return id === undefined ? undefined : shown?.model.boxes.find((b) => b.id === id);
}

/** The open box the pointer is inside: its arrows show while it is there, as a node's do on hover. */
let inside: string | undefined;
function markInside(id: string | undefined): void {
  if (id === inside) return;
  for (const part of layer.querySelectorAll('.node.inside')) part.classList.remove('inside');
  inside = id;
  if (id === undefined) return;
  for (const part of layer.querySelectorAll<SVGGElement>('.node.region'))
    if (part.dataset['id'] === id) part.classList.add('inside');
}

/** The point of the drawing under the pointer. */
function pointAt(e: MouseEvent): Point | undefined {
  const matrix = layer.getScreenCTM()?.inverse();
  return matrix && new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix);
}

/** The open group whose box is the innermost under the pointer, if any. */
function openGroupAt(e: MouseEvent): ContextBox | undefined {
  const at = pointAt(e);
  if (!shown || !at) return undefined;
  const groups = shown.model.boxes.filter((b) => b.group);
  const key = groupAt(
    shown.layout,
    groups.map((b) => b.id),
    at,
  );
  return groups.find((b) => b.id === key);
}

/** The innermost open box under the pointer. */
function boxAt(e: MouseEvent): string | undefined {
  const at = pointAt(e);
  return shown && at ? regionAt(shown.layout, at) : undefined;
}

svg.addEventListener('pointermove', (e) => {
  markInside(boxAt(e));
  // On a picked line, its box says what it links; off them, the box goes.
  const rows = panZoom.dragging || menu.open ? undefined : rowsOn(lineAt(e.target));
  if (rows) {
    tooltip.hide();
    return lineBox.show(rows, e.clientX, e.clientY);
  }
  lineBox.hide();
  const node = panZoom.dragging || menu.open ? undefined : nodeAt(e.target);
  if (!node) {
    const context = panZoom.dragging || menu.open ? undefined : contextAt(e.target);
    if (!context) return tooltip.hide();
    return tooltip.show(contextTooltip(context), e.clientX, e.clientY);
  }
  const way = wayAt(e.target);
  const bound = boundAt(e.target);
  const text = way ? wayTooltip(node, way) : bound ? boundTooltip(bound, node) : tooltipText(node);
  tooltip.show(text, e.clientX, e.clientY);
});
/** The marked nodes whose menu is open, and where, until the extension says whether they can be grouped. */
let asked: { ids: string[]; marked: GraphNode[]; at: Point } | undefined;

// A node's own menu, not the page's.
svg.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const node = nodeAt(e.target);
  acted = node?.id;
  tooltip.hide();
  const { model } = shown ?? {};
  if (!model) return;
  const marked = node && marks.has(node.id) ? marks.among(model.nodes) : [];
  // An open group's header, or the empty space in its box but in no box inside it.
  const inside = node ? undefined : openGroupAt(e);
  const context = node ? undefined : (contextAt(e.target) ?? inside);
  const entries =
    marked.length > 1
      ? markedEntries(marked)
      : node
        ? menuEntries(node, focusOf(model) !== undefined)
        : context?.group
          ? groupEntries(context.group.key)
          : viewEntries(model.nodes, boxAt(e));
  menu.show(entries, e.clientX, e.clientY);
  // Whether the marked nodes can be grouped takes the whole graph's structure: the extension says, and the entry joins the open menu.
  if (marked.length > 1) {
    const ids = marked.map((n) => n.id);
    asked = { ids, marked, at: { x: e.clientX, y: e.clientY } };
    api.postMessage({ type: 'canGroup', ids });
  }
});
svg.addEventListener('pointerleave', () => {
  tooltip.hide();
  lineBox.hide();
  markInside(undefined);
});

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = parseToWebview(event.data);
  if (message?.type === 'show') {
    // The menu, tooltip and picked line were for the old drawing.
    menu.hide();
    tooltip.hide();
    unpick();
    selection = message.selection;
    drawing = show(message.model, message.insAndOuts);
  } else if (message?.type === 'canGroup') {
    const pending = asked;
    asked = undefined;
    if (pending && message.ok && menu.open && pending.ids.join() === message.ids.join())
      menu.show(markedEntries(pending.marked, true), pending.at.x, pending.at.y);
  } else if (message?.type === 'selection') {
    select(message.selection);
  } else if (message?.type === 'tooLarge') {
    // What was drawn no longer matches the view: show the warning instead.
    latest++;
    picks = [];
    picked = undefined;
    lineBox.hide();
    shown = undefined;
    layer.replaceChildren();
    marks.clear();
    setStatus('');
    tooltip.hide();
    guard.show(message.nodes, message.limit, message.hasFocus);
  } else if (message?.type === 'code') {
    const { code } = message;
    const node = code && shown?.model.nodes.find((n) => n.id === code.id);
    if (code && node) codePanel.show(code, node.label, message.colors);
    else codePanel.hide();
  } else if (message?.type === 'recolor') {
    codePanel.recolor(message.id, message.colors);
  } else if (message?.type === 'export') {
    const { target, background } = message;
    void drawing.then(() => exportAs(target, background));
  }
});

// Producer and consumer colours are computed per theme kind, not CSS variables: redraw on a switch.
new MutationObserver(() => {
  if (!shown) return;
  drawScene(layer, shown.model, shown.layout, editorMetrics());
  paintMarks();
  select(selection);
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') unpick();
});

api.postMessage({ type: 'ready' });
