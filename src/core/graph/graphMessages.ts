import { isRecord } from '../typeGuards';
import type { BadgeWay } from '../nav/actions';
import type { EdgeKind, GraphEdge, GraphModel, GraphNode, TypedName } from './graphModel';
import type { NodeCode } from './nodeCode';

/** What a node's menu can do; each is the navigation view action of that name. */
export type NodeAction = 'focusHere' | 'traceToFocus' | 'hide' | 'openRegion' | 'closeRegion';

/** The file an export writes. */
export type ExportFormat = 'svg' | 'png';

/** How many levels a Levels choice expands; `custom` asks. */
export type LevelsChoice = number | 'all' | 'custom';

/**
 * Extension to webview: draw this model; or the view shows more nodes than
 * a quick layout allows (draw nothing, offer to draw anyway); or send the
 * drawing as an SVG or PNG file; or show a node's code below the graph (none: the
 * navigation view beside it shows the node, so hide it).
 */
export type ToWebview =
  | { type: 'show'; model: GraphModel }
  | { type: 'tooLarge'; nodes: number; limit: number }
  | { type: 'export'; format: ExportFormat }
  | { type: 'code'; code: NodeCode | undefined };

/**
 * Webview to extension: the script listens (send the model), a node was
 * clicked, its badge was clicked (expand or collapse that way), a menu
 * action or a number of levels was chosen on it, draw a large graph
 * anyway, or the file asked for: an SVG's text, a PNG's bytes in base64.
 */
export type FromWebview =
  | { type: 'ready' }
  | { type: 'select'; id: string }
  | { type: 'toggle'; id: string; way: BadgeWay }
  | { type: 'act'; id: string; action: NodeAction }
  | { type: 'levels'; id: string; way: BadgeWay; levels: LevelsChoice }
  | { type: 'drawAnyway' }
  | { type: 'exported'; format: ExportFormat; data: string };

/** What the page has VS Code keep over a window reload: the URI of the view it draws. */
export interface SavedGraph {
  view: string;
}

export function parseSavedGraph(data: unknown): SavedGraph | undefined {
  return isRecord(data) && typeof data['view'] === 'string' && data['view'] !== ''
    ? { view: data['view'] }
    : undefined;
}

/** A message for the webview, or undefined for anything malformed. */
export function parseToWebview(data: unknown): ToWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'show' && isModel(data['model']))
    return { type: 'show', model: data['model'] };
  if (data['type'] === 'tooLarge' && isCount(data['nodes']) && isCount(data['limit']))
    return { type: 'tooLarge', nodes: data['nodes'], limit: data['limit'] };
  if (data['type'] === 'export' && isFormat(data['format']))
    return { type: 'export', format: data['format'] };
  // Posting drops an undefined field: no code at all means none.
  if (data['type'] === 'code' && (data['code'] === undefined || isNodeCode(data['code'])))
    return { type: 'code', code: data['code'] };
  return undefined;
}

/** A message from the webview, or undefined for anything malformed. */
export function parseFromWebview(data: unknown): FromWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'ready') return { type: 'ready' };
  if (data['type'] === 'select' && typeof data['id'] === 'string')
    return { type: 'select', id: data['id'] };
  if (data['type'] === 'toggle' && typeof data['id'] === 'string' && isWay(data['way']))
    return { type: 'toggle', id: data['id'], way: data['way'] };
  if (data['type'] === 'act' && typeof data['id'] === 'string' && isAction(data['action']))
    return { type: 'act', id: data['id'], action: data['action'] };
  if (
    data['type'] === 'levels' &&
    typeof data['id'] === 'string' &&
    isWay(data['way']) &&
    isLevels(data['levels'])
  )
    return { type: 'levels', id: data['id'], way: data['way'], levels: data['levels'] };
  if (data['type'] === 'drawAnyway') return { type: 'drawAnyway' };
  if (data['type'] === 'exported' && isFormat(data['format']) && typeof data['data'] === 'string')
    return { type: 'exported', format: data['format'], data: data['data'] };
  return undefined;
}

const WAYS: readonly unknown[] = ['producers', 'consumers'] satisfies BadgeWay[];
const FORMATS: readonly unknown[] = ['svg', 'png'] satisfies ExportFormat[];

function isFormat(value: unknown): value is ExportFormat {
  return FORMATS.includes(value);
}
const ACTIONS: readonly unknown[] = [
  'focusHere',
  'traceToFocus',
  'hide',
  'openRegion',
  'closeRegion',
] satisfies NodeAction[];

function isWay(value: unknown): value is BadgeWay {
  return WAYS.includes(value);
}

function isAction(value: unknown): value is NodeAction {
  return ACTIONS.includes(value);
}

function isLevels(value: unknown): value is LevelsChoice {
  return value === 'all' || value === 'custom' || (isCount(value) && value > 0);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

const EDGE_KINDS: readonly unknown[] = [
  'use',
  'binding',
  'capture',
  'exit',
  'memory',
] satisfies EdgeKind[];

function isModel(value: unknown): value is GraphModel {
  return (
    isRecord(value) &&
    Array.isArray(value['nodes']) &&
    Array.isArray(value['edges']) &&
    value['nodes'].every(isNode) &&
    value['edges'].every(isEdge)
  );
}

function isNode(v: unknown): v is GraphNode {
  if (!isRecord(v)) return false;
  return (
    typeof v['id'] === 'string' &&
    (v['kind'] === 'op' || v['kind'] === 'argument') &&
    typeof v['label'] === 'string' &&
    Array.isArray(v['ways']) &&
    v['ways'].every(isWay) &&
    Array.isArray(v['expanded']) &&
    v['expanded'].every(isWay) &&
    (v['region'] === undefined || v['region'] === 'closed' || v['region'] === 'open') &&
    typeof v['focus'] === 'boolean' &&
    typeof v['traced'] === 'boolean' &&
    typeof v['summary'] === 'string' &&
    Array.isArray(v['types']) &&
    v['types'].every(isTypedName) &&
    typeof v['line'] === 'number' &&
    (v['parent'] === undefined || typeof v['parent'] === 'string') &&
    (v['section'] === undefined || typeof v['section'] === 'number') &&
    (v['sections'] === undefined ||
      (Array.isArray(v['sections']) && v['sections'].every((n) => typeof n === 'string')))
  );
}

function isNodeCode(v: unknown): v is NodeCode {
  return (
    isRecord(v) &&
    typeof v['id'] === 'string' &&
    typeof v['code'] === 'string' &&
    isCount(v['omitted']) &&
    typeof v['aliases'] === 'string'
  );
}

function isTypedName(value: unknown): value is TypedName {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    (value['type'] === undefined || typeof value['type'] === 'string')
  );
}

function isEdge(value: unknown): value is GraphEdge {
  return (
    isRecord(value) &&
    typeof value['source'] === 'string' &&
    typeof value['target'] === 'string' &&
    EDGE_KINDS.includes(value['kind']) &&
    typeof value['value'] === 'string' &&
    (value['operand'] === undefined || typeof value['operand'] === 'string')
  );
}
