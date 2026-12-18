import { describe, expect, it } from 'vitest';
import { graphHtml } from '../../src/ui/graph/graphHtml';

describe('graphHtml', () => {
  const html = graphHtml({
    cspSource: 'https://webview.example',
    nonce: 'abc123',
    scriptUri: 'https://webview.example/dist/graph.js?a=1&b="2"',
    view: 'mlir-pass-lens-nav:/3/"x".mlir',
  });
  const csp = /content="([^"]*)"/.exec(html)![1]!;

  it('allows only its own script and style, by nonce, and nothing remote', () => {
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'nonce-abc123'");
    expect(csp).toContain("style-src 'nonce-abc123'");
    expect(csp).not.toMatch(/unsafe-(inline|eval)|\*/);
  });

  it('loads the script with the nonce, its URI escaped', () => {
    expect(html).toContain(
      '<script nonce="abc123" src="https://webview.example/dist/graph.js?a=1&amp;b=&quot;2&quot;">',
    );
    expect(html).toContain('<style nonce="abc123">');
  });

  it('names the view it draws, escaped, for the page to save', () => {
    expect(html).toContain('<body data-view="mlir-pass-lens-nav:/3/&quot;x&quot;.mlir">');
  });

  it('dashes only the lines round a loop: what it carries and a change the next iteration reads', () => {
    const dashed = html
      .split('\n')
      .filter((line) => /^#graph \.edge-\w+.*stroke-dasharray: 6 4/.test(line))
      .flatMap((line) => line.match(/\.edge-\w+/g) ?? []);
    expect(dashed).toEqual(['.edge-carry', '.edge-next']);
  });
});
