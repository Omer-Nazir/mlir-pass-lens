import ELK from 'elkjs/lib/elk.bundled.js';
import type { GraphModel } from '../../src/core/graph/graphModel';
import { type Layout, layoutGraph } from '../../src/webview/layout';
import { junctionNameSize, nodeSize, regionFrame } from '../../src/webview/sizes';

export const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };

/** Lays a model out with the webview's own sizing rules at a fixed character width. */
export const layOut = (model: GraphModel): Promise<Layout> =>
  layoutGraph(
    model,
    (node, loopVariable) => nodeSize(node, metrics, loopVariable),
    new ELK(),
    (node, names, loose) => regionFrame(node, metrics, names, loose),
    (name) => junctionNameSize(name, metrics),
  );

/** Lays a model out with every node 100x24 and a header and name strip on boxes with arguments. */
export const layOutUniform = (model: GraphModel): Promise<Layout> =>
  layoutGraph(
    model,
    () => ({ width: 100, height: 24 }),
    new ELK(),
    (_, args) => ({
      header: 24,
      minWidth: 100,
      strip: args.length > 0 ? 20 : 0,
      portGap: args.length > 0 ? 60 : 0,
    }),
  );
