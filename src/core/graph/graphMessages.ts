import { isRecord } from '../typeGuards';
import type { EdgeKind, GraphEdge, GraphModel, GraphNode, TypedName } from './graphModel';

/** Extension to webview: draw this model; or send the drawing as an SVG file. */
export type ToWebview = { type: 'show'; model: GraphModel } | { type: 'export' };

/** Webview to extension: the script listens (send the model), a node was clicked, or the SVG asked for. */
export type FromWebview =
  { type: 'ready' } | { type: 'select'; id: string } | { type: 'exported'; svg: string };

/** A message for the webview, or undefined for anything malformed. */
export function parseToWebview(data: unknown): ToWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'show' && isModel(data['model']))
    return { type: 'show', model: data['model'] };
  if (data['type'] === 'export') return { type: 'export' };
  return undefined;
}

/** A message from the webview, or undefined for anything malformed. */
export function parseFromWebview(data: unknown): FromWebview | undefined {
  if (!isRecord(data)) return undefined;
  if (data['type'] === 'ready') return { type: 'ready' };
  if (data['type'] === 'select' && typeof data['id'] === 'string')
    return { type: 'select', id: data['id'] };
  if (data['type'] === 'exported' && typeof data['svg'] === 'string')
    return { type: 'exported', svg: data['svg'] };
  return undefined;
}

const ROLES: readonly unknown[] = ['focus', 'producer', 'consumer', 'related'];
const EDGE_KINDS: readonly unknown[] = ['use', 'binding', 'capture'] satisfies EdgeKind[];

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
    ROLES.includes(v['role']) &&
    (v['level'] === undefined || typeof v['level'] === 'number') &&
    typeof v['chainEnd'] === 'boolean' &&
    typeof v['expanded'] === 'boolean' &&
    typeof v['focus'] === 'boolean' &&
    typeof v['traced'] === 'boolean' &&
    typeof v['summary'] === 'string' &&
    Array.isArray(v['types']) &&
    v['types'].every(isTypedName) &&
    typeof v['line'] === 'number' &&
    (v['parent'] === undefined || typeof v['parent'] === 'string')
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
    typeof value['value'] === 'string'
  );
}
