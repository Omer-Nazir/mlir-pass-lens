import { describe, expect, it } from 'vitest';
import { exportArea, lineBoxLayout } from '../../src/webview/lineBoxLayout';
import type { DetailRow } from '../../src/webview/lineDetails';

const metrics = { measure: (text: string) => text.length * 8, lineHeight: 18 };
const ROWS: DetailRow[] = [
  { text: '%r:2 = scf.for', kind: 'end' },
  { text: '  ↓ %r#0', kind: 'value' },
  { text: '%out = arith.addf', kind: 'end' },
];

describe("a line's box drawn into an export", () => {
  it('puts one row a line inside the box, from its corner', () => {
    const { box, rows } = lineBoxLayout(ROWS, { x: 100, y: 50 }, metrics);
    expect(rows.map((r) => r.y)).toEqual([50 + 4 + 9, 50 + 4 + 27, 50 + 4 + 45]);
    expect(rows.map((r) => r.kind)).toEqual(['end', 'value', 'end']);
    expect(box).toEqual({ x: 100, y: 50, width: 17 * 8 + 16, height: 3 * 18 + 8 });
  });

  it('turns leading spaces into room, which a file would drop', () => {
    const { rows } = lineBoxLayout(ROWS, { x: 0, y: 0 }, metrics);
    expect(rows[1]).toMatchObject({ text: '↓ %r#0', x: 8 + 2 * 8 });
    expect(rows[0]).toMatchObject({ text: '%r:2 = scf.for', x: 8 });
  });

  it('widens the export to a box reaching past the drawing', () => {
    const size = { width: 300, height: 200 };
    expect(exportArea(size, undefined)).toEqual({ x: 0, y: 0, width: 300, height: 200 });
    expect(exportArea(size, { x: 10, y: 10, width: 50, height: 20 })).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 200,
    });
    expect(exportArea(size, { x: 280, y: -30, width: 100, height: 40 })).toEqual({
      x: 0,
      y: -30,
      width: 380,
      height: 230,
    });
  });
});
