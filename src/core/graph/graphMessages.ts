import type { SubRegionWay } from '../nav/regions';
import { isRecord } from '../typeGuards';
import type { BadgeWay } from '../nav/actions';
import type { Selection } from '../nav/selection';
import type { Tint, TintRole } from '../nav/nodeTint';
import type {
  BoundRole,
  ContextBox,
  EdgeKind,
  GraphEdge,
  GraphModel,
  GraphNode,
  GroupInfo,
  LoopBound,
  TypedName,
} from './graphModel';
import { isStyledText, type StyledText } from '../highlight/styledText';
import type { CodeHint } from './codeHints';
import type { NodeCode } from './nodeCode';
import { type InsAndOuts, isInsAndOuts, type OperandGroups } from './operandGroups';

/** What a node's menu can do; each is the navigation view action of that name. */
export type NodeAction =
  | 'focusHere'
  | 'traceToFocus'
  | 'clearTrace'
  | 'hide'
  | 'openRegion'
  | 'closeRegion'
  | 'collapseSubRegions'
  | 'collapseAllSubRegions'
  | 'expandSubRegions'
  | 'expandAllSubRegions'
  | 'pin'
  | 'unpin'
  | 'addTag'
  | 'editTags';

/** What the menu of several marked nodes can do to all of them. */
export type NodesAction = Extract<NodeAction, 'hide' | 'pin' | 'unpin'>;

/** What a group's menu can do to it; the extension asks for a new name. */
export type GroupAction = 'rename' | 'ungroup' | 'hide' | 'pin';

/** What the graph's menus can do to the view as a whole. */
export type ViewAction =
  | 'showWholeGraph'
  | 'showOnlyFocus'
  | 'collapseRegions'
  | 'collapseAllRegions'
  | 'expandRegions'
  | 'expandAllRegions'
  | 'unfocus'
  | 'unpinAll';

/** What an export makes: an SVG or PNG file, or a PNG on the clipboard. */
export type ExportTarget = 'svg' | 'png' | 'copy';

/** An export's colours: the current theme's without a background, or a light or dark theme's. */
export type ExportBackground = 'transparent' | 'light' | 'dark';

export interface ExportRequest {
  target: ExportTarget;
  background: ExportBackground;
}

/** How many levels a Levels choice expands; `custom` asks. */
export type LevelsChoice = number | 'all' | 'custom';

/**
 * Extension to webview: draw this model, with its colours about this node; or another
 * node was probed in the navigation view; or the view shows more nodes than
 * a quick layout allows (draw nothing, offer to draw anyway or only the focus); or send the
 * drawing as an SVG or PNG file, or copy it; or show a node's code below the graph (none: the
 * navigation view beside it shows the node, so hide it), coloured when an
 * MLIR grammar is installed; or new colours for the code shown (the theme
 * changed), if it still shows.
 */
export type ToWebview =
  | { type: 'show'; model: GraphModel; selection: Selection; insAndOuts: InsAndOuts }
  | { type: 'selection'; selection: Selection }
  | { type: 'tooLarge'; nodes: number; limit: number; hasFocus: boolean }
  | ({ type: 'export' } & ExportRequest)
  | { type: 'code'; code: NodeCode | undefined; colors?: CodeColors }
  | { type: 'recolor'; id: string; colors: CodeColors }
  | { type: 'canGroup'; ids: string[]; ok: boolean };

/** A node's code and its alias definitions, coloured. */
export interface CodeColors {
  code: StyledText;
  aliases: StyledText;
}

/**
 * Webview to extension: the script listens (send the model), a node was
 * clicked (show its code), the node the colours are about changed (a probe, or
 * back to the focus), its badge was clicked (expand or collapse that way), a menu
 * action or a number of levels was chosen on it, or an action on several nodes or on the view, draw a large graph
 * anyway, the export asked for is done (with an SVG's text, a PNG's bytes in
 * base64, or nothing for a copy), or it failed; or a group's chevron was clicked
 * (open or close the group, by its key).
 */
export type FromWebview =
  | { type: 'ready' }
  | { type: 'showCode'; id: string }
  | { type: 'probe'; selection: Selection }
  | { type: 'toggle'; id: string; way: BadgeWay }
  | { type: 'act'; id: string; action: NodeAction }
  | { type: 'actOnAll'; ids: string[]; action: NodesAction }
  | { type: 'view'; action: ViewAction }
  | { type: 'canGroup'; ids: string[] }
  | { type: 'group'; ids: string[] }
  | { type: 'groupAct'; key: string; action: GroupAction }
  | { type: 'levels'; id: string; way: BadgeWay; levels: LevelsChoice }
  | { type: 'drawAnyway' }
  | ({ type: 'exported'; data: string } & ExportRequest)
  | ({ type: 'exportFailed'; reason: string } & ExportRequest)
  | { type: 'setGroupOpen'; id: string; open: boolean };

/**
 * What the page has VS Code keep while its tab is hidden and over a window
 * reload: the URI of the view it draws, and whether its code panel wraps long lines.
 */
export interface SavedGraph {
  view: string;
  wrapCode: boolean;
}

export function parseSavedGraph(data: unknown): SavedGraph | undefined {
  return isRecord(data) && typeof data['view'] === 'string' && data['view'] !== ''
    ? { view: data['view'], wrapCode: data['wrapCode'] === true }
    : undefined;
}

/** A message for the webview, or undefined for anything malformed. */
export function parseToWebview(data: unknown): ToWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'show' && isModel(data['model']) && isSelection(data['selection'])) {
    const insAndOuts = isInsAndOuts(data['insAndOuts']) ? data['insAndOuts'] : 'grouped';
    return { type: 'show', model: data['model'], selection: data['selection'], insAndOuts };
  }
  if (data['type'] === 'selection' && isSelection(data['selection']))
    return { type: 'selection', selection: data['selection'] };
  if (data['type'] === 'tooLarge' && isCount(data['nodes']) && isCount(data['limit'])) {
    const { nodes, limit, hasFocus } = data;
    return { type: 'tooLarge', nodes, limit, hasFocus: hasFocus === true };
  }
  if (data['type'] === 'export' && isTarget(data['target']) && isBackground(data['background']))
    return { type: 'export', target: data['target'], background: data['background'] };
  // Posting drops an undefined field: no code at all means none.
  if (data['type'] === 'code' && (data['code'] === undefined || isNodeCode(data['code']))) {
    const colors = data['colors'];
    // Colours that do not fit are dropped: the code still shows, plain.
    return isCodeColors(colors)
      ? { type: 'code', code: data['code'], colors }
      : { type: 'code', code: data['code'] };
  }
  if (data['type'] === 'recolor' && typeof data['id'] === 'string' && isCodeColors(data['colors']))
    return { type: 'recolor', id: data['id'], colors: data['colors'] };
  if (data['type'] === 'canGroup' && isIds(data['ids']))
    return { type: 'canGroup', ids: data['ids'], ok: data['ok'] === true };
  return undefined;
}

/** A message from the webview, or undefined for anything malformed. */
export function parseFromWebview(data: unknown): FromWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'ready') return { type: 'ready' };
  if (data['type'] === 'showCode' && typeof data['id'] === 'string')
    return { type: 'showCode', id: data['id'] };
  if (data['type'] === 'probe' && isSelection(data['selection']))
    return { type: 'probe', selection: data['selection'] };
  if (data['type'] === 'toggle' && typeof data['id'] === 'string' && isWay(data['way']))
    return { type: 'toggle', id: data['id'], way: data['way'] };
  if (data['type'] === 'act' && typeof data['id'] === 'string' && isAction(data['action']))
    return { type: 'act', id: data['id'], action: data['action'] };
  if (data['type'] === 'actOnAll' && isIds(data['ids']) && isNodesAction(data['action']))
    return { type: 'actOnAll', ids: data['ids'], action: data['action'] };
  if (data['type'] === 'view' && isViewAction(data['action']))
    return { type: 'view', action: data['action'] };
  if (data['type'] === 'canGroup' && isIds(data['ids']))
    return { type: 'canGroup', ids: data['ids'] };
  if (data['type'] === 'group' && isIds(data['ids'])) return { type: 'group', ids: data['ids'] };
  if (
    data['type'] === 'groupAct' &&
    typeof data['key'] === 'string' &&
    isGroupAction(data['action'])
  )
    return { type: 'groupAct', key: data['key'], action: data['action'] };
  if (
    data['type'] === 'levels' &&
    typeof data['id'] === 'string' &&
    isWay(data['way']) &&
    isLevels(data['levels'])
  )
    return { type: 'levels', id: data['id'], way: data['way'], levels: data['levels'] };
  if (data['type'] === 'drawAnyway') return { type: 'drawAnyway' };
  if (
    data['type'] === 'setGroupOpen' &&
    typeof data['id'] === 'string' &&
    typeof data['open'] === 'boolean'
  )
    return { type: 'setGroupOpen', id: data['id'], open: data['open'] };
  if (isTarget(data['target']) && isBackground(data['background'])) {
    const request = { target: data['target'], background: data['background'] };
    if (data['type'] === 'exported' && typeof data['data'] === 'string')
      return { type: 'exported', ...request, data: data['data'] };
    if (data['type'] === 'exportFailed' && typeof data['reason'] === 'string')
      return { type: 'exportFailed', ...request, reason: data['reason'] };
  }
  return undefined;
}

const WAYS: readonly unknown[] = ['producers', 'consumers'] satisfies BadgeWay[];
const TARGETS: readonly unknown[] = ['svg', 'png', 'copy'] satisfies ExportTarget[];
const BACKGROUNDS: readonly unknown[] = [
  'transparent',
  'light',
  'dark',
] satisfies ExportBackground[];

function isTarget(value: unknown): value is ExportTarget {
  return TARGETS.includes(value);
}

function isBackground(value: unknown): value is ExportBackground {
  return BACKGROUNDS.includes(value);
}

const ACTIONS: readonly unknown[] = [
  'focusHere',
  'traceToFocus',
  'clearTrace',
  'hide',
  'openRegion',
  'closeRegion',
  'collapseSubRegions',
  'collapseAllSubRegions',
  'expandSubRegions',
  'expandAllSubRegions',
  'pin',
  'unpin',
  'addTag',
  'editTags',
] satisfies NodeAction[];

const NODES_ACTIONS: readonly unknown[] = ['hide', 'pin', 'unpin'] satisfies NodesAction[];

const VIEW_ACTIONS: readonly unknown[] = [
  'showWholeGraph',
  'showOnlyFocus',
  'collapseRegions',
  'collapseAllRegions',
  'expandRegions',
  'expandAllRegions',
  'unfocus',
  'unpinAll',
] satisfies ViewAction[];

const GROUP_ACTIONS: readonly unknown[] = [
  'rename',
  'ungroup',
  'hide',
  'pin',
] satisfies GroupAction[];

function isGroupAction(value: unknown): value is GroupAction {
  return GROUP_ACTIONS.includes(value);
}

function isViewAction(value: unknown): value is ViewAction {
  return VIEW_ACTIONS.includes(value);
}

function isWay(value: unknown): value is BadgeWay {
  return WAYS.includes(value);
}

function isAction(value: unknown): value is NodeAction {
  return ACTIONS.includes(value);
}

function isNodesAction(value: unknown): value is NodesAction {
  return NODES_ACTIONS.includes(value);
}

function isIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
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
  'carry',
  'capture',
  'exit',
  'leave',
  'memory',
  'next',
] satisfies EdgeKind[];

/** Posting drops an undefined id: none is selected where there is no focus. */
function isSelection(value: unknown): value is Selection {
  return (
    isRecord(value) &&
    (value['id'] === undefined || typeof value['id'] === 'string') &&
    typeof value['direct'] === 'boolean'
  );
}

function isModel(value: unknown): value is GraphModel {
  return (
    isRecord(value) &&
    Array.isArray(value['nodes']) &&
    Array.isArray(value['boxes']) &&
    Array.isArray(value['edges']) &&
    value['nodes'].every(isNode) &&
    value['boxes'].every(isContextBox) &&
    value['edges'].every(isEdge)
  );
}

function isContextBox(v: unknown): v is ContextBox {
  return isRecord(v) && hasBoxFields(v);
}

/** What a node and a box that is no node both have. */
function hasBoxFields(v: Record<string, unknown>): boolean {
  return (
    typeof v['id'] === 'string' &&
    typeof v['label'] === 'string' &&
    typeof v['summary'] === 'string' &&
    Array.isArray(v['types']) &&
    v['types'].every(isTypedName) &&
    (v['box'] === undefined || typeof v['box'] === 'string') &&
    (v['section'] === undefined || typeof v['section'] === 'number') &&
    (v['sections'] === undefined ||
      (Array.isArray(v['sections']) && v['sections'].every((n) => typeof n === 'string'))) &&
    (v['operandGroups'] === undefined || isOperandGroups(v['operandGroups'])) &&
    (v['group'] === undefined || isGroupInfo(v['group']))
  );
}

function isGroupInfo(v: unknown): v is GroupInfo {
  return (
    isRecord(v) &&
    typeof v['key'] === 'string' &&
    typeof v['name'] === 'string' &&
    isCount(v['count']) &&
    isNames(v['ops']) &&
    typeof v['open'] === 'boolean'
  );
}

function isOperandGroups(v: unknown): v is OperandGroups {
  return isRecord(v) && [v['ins'], v['outs'], v['other']].every(isNames);
}

function isNames(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((n) => typeof n === 'string');
}

function isNode(v: unknown): v is GraphNode {
  return (
    isRecord(v) &&
    hasBoxFields(v) &&
    (v['kind'] === 'op' || v['kind'] === 'argument' || v['kind'] === 'group') &&
    Array.isArray(v['ways']) &&
    v['ways'].every(isWay) &&
    Array.isArray(v['expanded']) &&
    v['expanded'].every(isWay) &&
    (v['region'] === undefined || v['region'] === 'closed' || v['region'] === 'open') &&
    Array.isArray(v['subRegions']) &&
    v['subRegions'].every((way) => SUB_REGION_WAYS.includes(way)) &&
    typeof v['focus'] === 'boolean' &&
    isTint(v['tint']) &&
    (v['loopLevels'] === undefined || isLoopLevels(v['loopLevels'])) &&
    typeof v['traced'] === 'boolean' &&
    typeof v['pinned'] === 'boolean' &&
    typeof v['grouped'] === 'boolean' &&
    Array.isArray(v['tags']) &&
    v['tags'].every((tag) => typeof tag === 'string') &&
    typeof v['line'] === 'number' &&
    (v['parent'] === undefined || typeof v['parent'] === 'string') &&
    isNames(v['modifies']) &&
    (v['argumentGroup'] === undefined ||
      v['argumentGroup'] === 'ins' ||
      v['argumentGroup'] === 'outs')
  );
}

const SUB_REGION_WAYS: readonly unknown[] = [
  'collapse',
  'collapseAll',
  'expand',
  'expandAll',
] satisfies SubRegionWay[];

const TINT_ROLES: readonly unknown[] = [
  'focus',
  'producer',
  'consumer',
  'loop',
  'related',
  'plain',
] satisfies TintRole[];

function isTint(v: unknown): v is Tint {
  return (
    isRecord(v) &&
    TINT_ROLES.includes(v['role']) &&
    (v['level'] === undefined || isCount(v['level'])) &&
    (v['steps'] === undefined || (Array.isArray(v['steps']) && v['steps'].every(isCount)))
  );
}

function isLoopLevels(v: unknown): boolean {
  return isRecord(v) && isCount(v['producer']) && isCount(v['consumer']);
}

function isNodeCode(v: unknown): v is NodeCode {
  return (
    isRecord(v) &&
    typeof v['id'] === 'string' &&
    typeof v['code'] === 'string' &&
    Array.isArray(v['hints']) &&
    v['hints'].every(isCodeHint) &&
    isCount(v['omitted']) &&
    typeof v['aliases'] === 'string'
  );
}

function isCodeHint(v: unknown): v is CodeHint {
  return isRecord(v) && isCount(v['line']) && isCount(v['column']) && typeof v['text'] === 'string';
}

function isCodeColors(v: unknown): v is CodeColors {
  return isRecord(v) && isStyledText(v['code']) && isStyledText(v['aliases']);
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
    (value['operand'] === undefined || typeof value['operand'] === 'string') &&
    (value['bound'] === undefined || isLoopBound(value['bound'])) &&
    (value['as'] === undefined || typeof value['as'] === 'string') &&
    (value['section'] === undefined || isCount(value['section'])) &&
    (value['loop'] === undefined || typeof value['loop'] === 'string')
  );
}

const BOUND_ROLES: readonly unknown[] = ['start', 'step', 'end'] satisfies BoundRole[];

function isLoopBound(value: unknown): value is LoopBound {
  return (
    isRecord(value) && BOUND_ROLES.includes(value['role']) && typeof value['variable'] === 'string'
  );
}
