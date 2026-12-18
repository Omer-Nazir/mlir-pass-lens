import { describe, expect, it } from 'vitest';
import { graphHtml } from '../../src/ui/graph/graphHtml';
import {
  CO_FOCUS_WIDTH,
  coFocusOutlineOf,
  MARK_WIDTH,
  markOutlineOf,
  type Rounded,
} from '../../src/webview/outlines';

/** The inside edge of a stroke of `width` drawn along `shape`. */
function innerEdge(shape: Rounded, width: number): Rounded {
  const by = width / 2;
  return {
    x: shape.x + by,
    y: shape.y + by,
    width: shape.width - 2 * by,
    height: shape.height - 2 * by,
    rx: shape.rx - by,
  };
}

function outerEdge(shape: Rounded, width: number): Rounded {
  return innerEdge(shape, -width);
}

const page = graphHtml({ cspSource: '', nonce: '', scriptUri: '', view: '' });

/** The declarations of the page's rule for exactly `selector`. */
function rule(selector: string): string {
  const line = page.split('\n').find((l) => l.startsWith(`${selector} {`));
  expect(line, selector).toBeDefined();
  return line!;
}

describe('a mark outline', () => {
  const box: Rounded = { x: 10, y: 20, width: 120, height: 24, rx: 3 };

  it('lies against the box, with no gap at the sides or the corners', () => {
    expect(innerEdge(markOutlineOf(box, undefined), MARK_WIDTH)).toEqual(box);
  });

  it('follows a round box, as a loop variable', () => {
    const round = { ...box, rx: box.height / 2 };
    expect(innerEdge(markOutlineOf(round, undefined), MARK_WIDTH)).toEqual(round);
  });

  it('lies against a co-focus outline, outside it, so both show', () => {
    const coFocus = coFocusOutlineOf(box);
    expect(innerEdge(markOutlineOf(box, coFocus), MARK_WIDTH)).toEqual(
      outerEdge(coFocus, CO_FOCUS_WIDTH),
    );
  });

  it('is a solid line of its width in the focus border colour, shown only while marked', () => {
    const style = rule('#graph .mark-outline');
    expect(style).toContain(`stroke-width: ${MARK_WIDTH};`);
    expect(style).toContain('stroke: var(--vscode-focusBorder);');
    expect(style).toContain('display: none;');
    expect(style).not.toMatch(/dash/);
    expect(rule('#graph .marked > .mark-outline')).toContain('display: inline;');
    expect(rule('#graph .co-focus-outline')).toContain(`stroke-width: ${CO_FOCUS_WIDTH};`);
    expect(page).not.toMatch(/outline-offset/);
  });
});
