/** What the graph page needs from its webview: CSP source, a fresh nonce, the script's URI. */
export interface GraphPage {
  cspSource: string;
  nonce: string;
  scriptUri: string;
  /** The URI of the navigation view it draws, which the page saves for a window reload. */
  view: string;
}

/**
 * The graph webview's page. The CSP allows only the bundled script and the
 * stylesheet below (both by nonce) and nothing remote; colours come from the
 * theme's CSS variables, so they follow theme changes by themselves.
 */
export function graphHtml(page: GraphPage): string {
  const nonce = attribute(page.nonce);
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    `img-src ${attribute(page.cspSource)} data:`,
    `font-src ${attribute(page.cspSource)}`,
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style nonce="${nonce}">${STYLE}</style>
</head>
<body data-view="${attribute(page.view)}">
<script nonce="${nonce}" src="${attribute(page.scriptUri)}"></script>
</body>
</html>`;
}

const STYLE = `
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
body { background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }
#graph { display: block; width: 100vw; height: 100vh; cursor: grab; user-select: none; }
#graph.dragging { cursor: grabbing; }
#graph text { font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); white-space: pre; }
#graph .node, #graph .bound { cursor: pointer; }
#graph.dragging .node, #graph.dragging .bound { cursor: grabbing; }
#graph .label { fill: var(--vscode-editor-foreground); }
#graph .context { cursor: inherit; }
#graph .context .label { fill: var(--vscode-descriptionForeground); }
#graph .tags { fill: var(--vscode-descriptionForeground); }
#graph .node-base { fill: var(--vscode-editor-background); }
#graph .node-tint { stroke-width: 1; }
#graph .selected .node-tint { stroke-width: 2; }
#graph .group-outline { fill: none; stroke: var(--vscode-mlirPassLens-groupMark); stroke-width: 2; pointer-events: none; }
#graph .selected .group-outline { stroke-width: 3; }
#graph .faded { opacity: 0.35; }
#graph .edge { fill: none; stroke: var(--vscode-descriptionForeground); stroke-width: 1.2; }
#graph .edge-binding, #graph .edge-exit, #graph .edge-leave, #graph .edge-next { stroke-dasharray: 6 4; }
#graph .edge-capture { stroke-dasharray: 1.5 3; }
#graph .arrow-head { fill: var(--vscode-descriptionForeground); }
#graph .edge.linked { stroke: var(--vscode-editor-foreground); stroke-width: 2; }
#graph .arrow-head.linked { fill: var(--vscode-editor-foreground); }
#graph .edge-memory, #graph .edge-memory.linked, #graph .detour { fill: none; stroke: var(--vscode-mlirPassLens-modifiedLine); stroke-width: 2.4; stroke-dasharray: 0.1 4.4; stroke-linecap: round; }
#graph .edge-memory.linked, #graph .detour.linked { stroke-width: 3.2; }
#graph .detour { pointer-events: none; }
#graph .arrow-head.modified { fill: var(--vscode-mlirPassLens-modifiedLine); }
#graph .edge-hit { fill: none; stroke: transparent; stroke-width: 12px; vector-effect: non-scaling-stroke; pointer-events: stroke; }
#tooltip, #line-box { display: none; position: fixed; z-index: 1; max-width: min(80vw, 900px); padding: 4px 8px; pointer-events: none;
  background: var(--vscode-editorHoverWidget-background); color: var(--vscode-editorHoverWidget-foreground);
  border: 1px solid var(--vscode-editorHoverWidget-border); border-radius: 3px;
  font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size);
  white-space: pre-wrap; overflow-wrap: anywhere; }
#line-box .value, #line-box .note { color: var(--vscode-descriptionForeground); }
#line-box .note { font-style: italic; }
#graph .region-toggle { cursor: pointer; }
#graph .toggle-hit { fill: transparent; stroke: none; }
#graph .chevron { fill: none; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
#graph .pin { fill: none; stroke: var(--vscode-editor-foreground); stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
#graph .pinned .arg-name { text-decoration: underline; }
#graph .region-toggle:hover .chevron { stroke: var(--vscode-editor-foreground) !important; }
#graph .strip { fill: var(--vscode-editor-foreground); fill-opacity: 0.06; stroke: none; }
#graph .cell-band { fill: var(--vscode-editor-foreground); fill-opacity: 0.07; stroke: none; pointer-events: none; }
#graph .cell-divider { fill: none; stroke: var(--vscode-descriptionForeground); stroke-width: 1; pointer-events: none; }
#graph .cell-caption { fill: var(--vscode-descriptionForeground); pointer-events: none; }
#graph .arg-hit { fill: transparent; stroke: none; }
#graph .arg-name { fill: var(--vscode-editor-foreground); }
#graph .arg.unused .arg-name { fill: var(--vscode-descriptionForeground); }
#graph .way { cursor: pointer; opacity: 0; }
#graph .node:hover .way, #graph .node.selected .way, #graph .node.inside .way { opacity: 1; }
#graph .way-hit { fill: transparent; stroke: none; }
#graph .way-arrow { fill: var(--vscode-descriptionForeground); stroke: var(--vscode-descriptionForeground); stroke-width: 1.2; stroke-linejoin: round; }
#graph .way.expanded .way-arrow { fill: none; }
#graph .way:hover .way-arrow { stroke: var(--vscode-editor-foreground); }
#graph .way:not(.expanded):hover .way-arrow { fill: var(--vscode-editor-foreground); }
#graph .frame { pointer-events: none; }
#graph .section-outline { fill: none; stroke: var(--vscode-descriptionForeground); stroke-opacity: 0.6; stroke-dasharray: 4 3; }
#graph .section-name { fill: var(--vscode-descriptionForeground); font-style: italic; }
#graph .junction { fill: var(--vscode-descriptionForeground); pointer-events: none; }
#graph .junction-name { fill: var(--vscode-descriptionForeground); font-style: italic; pointer-events: none; }
#graph .junction.linked, #graph .junction-name.linked { fill: var(--vscode-editor-foreground); }
#graph .junction.modified { fill: var(--vscode-mlirPassLens-modifiedLine); }
/* A double-clicked line, over the colours above; an export shows it as it is shown. */
#graph .edge.picked, #graph .detour.picked { stroke: var(--vscode-focusBorder); stroke-width: 2.6; }
#graph .edge-memory.picked, #graph .detour.picked { stroke-width: 3.4; }
#graph .arrow-head.picked, #graph .junction.picked { fill: var(--vscode-focusBorder); }
#graph .junction-name.picked { fill: var(--vscode-editor-foreground); }
/* The box a double-clicked line opens, drawn into an export as the page shows it. */
#graph .line-box-frame { fill: var(--vscode-editorHoverWidget-background); stroke: var(--vscode-editorHoverWidget-border); stroke-width: 1; }
#graph .line-box-text { fill: var(--vscode-editorHoverWidget-foreground); }
#graph .line-box-text.value, #graph .line-box-text.note { fill: var(--vscode-descriptionForeground); }
#graph .line-box-text.note { font-style: italic; }
#graph .region-tint { fill-opacity: 0.35; stroke-width: 1.5; }
#graph .head-tint { stroke: none !important; }
#graph .header { fill: transparent; }
#node-menu { display: none; position: fixed; z-index: 2; min-width: 12em; padding: 4px 0; border-radius: 4px;
  background: var(--vscode-menu-background); color: var(--vscode-menu-foreground);
  border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, transparent));
  box-shadow: 0 2px 8px var(--vscode-widget-shadow); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
#node-menu button { border: none; background: none; color: inherit; font: inherit; cursor: pointer; text-align: left; }
#node-menu button.item { display: block; width: 100%; padding: 3px 16px; }
#node-menu .levels { display: flex; align-items: center; gap: 2px; padding: 3px 8px 3px 16px; white-space: nowrap; }
#node-menu .levels span { margin-right: 6px; }
#node-menu button.level { padding: 1px 6px; border-radius: 3px; }
#node-menu button:hover, #node-menu button:focus { outline: none;
  background: var(--vscode-menu-selectionBackground); color: var(--vscode-menu-selectionForeground); }
#size-guard { display: none; position: fixed; top: 30%; left: 50%; transform: translateX(-50%); max-width: 32em; padding: 12px 16px;
  background: var(--vscode-editorWidget-background); color: var(--vscode-editorWidget-foreground);
  border: 1px solid var(--vscode-editorWidget-border); border-radius: 4px; font-family: var(--vscode-font-family); }
#size-guard button { padding: 4px 12px; border: none; border-radius: 2px; cursor: pointer;
  background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-family: inherit; }
#size-guard button + button { margin-left: 8px; }
#size-guard button:hover { background: var(--vscode-button-hoverBackground); }
#code-panel { display: none; position: fixed; left: 0; right: 0; bottom: 0; max-height: 40vh; flex-direction: column; z-index: 1;
  background: var(--vscode-editor-background); border-top: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
#code-panel.open { display: flex; }
#code-panel .body { overflow: auto; }
#code-panel .header { display: flex; flex-shrink: 0; align-items: center; gap: 4px; padding: 2px 4px 2px 12px;
  background: var(--vscode-editorWidget-background); color: var(--vscode-descriptionForeground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
#code-panel .title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
#code-panel .header button { border: 1px solid transparent; border-radius: 3px; background: none; color: inherit; font-family: inherit; cursor: pointer; padding: 0 6px; }
#code-panel .header .close { font-size: 1.2em; }
#code-panel .header button:hover { color: var(--vscode-editor-foreground); }
#code-panel .header button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
#code-panel .header button[aria-pressed="true"] { color: var(--vscode-inputOption-activeForeground);
  background: var(--vscode-inputOption-activeBackground); border-color: var(--vscode-inputOption-activeBorder); }
#code-panel pre { margin: 0; padding: 6px 12px; font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); white-space: pre; }
#code-panel .hint::before { content: attr(data-hint); margin-left: 0.33em; white-space: nowrap;
  color: var(--vscode-editorInlayHint-foreground); background: var(--vscode-editorInlayHint-background); }
#code-panel.wrap pre { white-space: pre-wrap; overflow-wrap: anywhere; }
#code-panel.wrap .line { --hang: min(calc((var(--indent) + 4) * 1ch), 40vw); display: block; padding-left: var(--hang); text-indent: calc(-1 * var(--hang)); }
#code-panel .aliases { border-top: 1px dashed var(--vscode-widget-border, var(--vscode-descriptionForeground)); color: var(--vscode-descriptionForeground); }
#code-panel .more { padding: 0 12px 6px; color: var(--vscode-descriptionForeground); font-family: var(--vscode-font-family); }
/* Of the page, not of the drawn graph: an export leaves it out. */
.marked .tint:not(.head-tint), .marked .arg-hit { outline: 2px dashed var(--vscode-focusBorder); outline-offset: 3px; }
#status { position: fixed; left: 12px; bottom: 8px; color: var(--vscode-descriptionForeground); font-family: var(--vscode-font-family); }
#status.error { color: var(--vscode-errorForeground); }
`;

/** Escapes text for a double-quoted HTML attribute. */
function attribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
