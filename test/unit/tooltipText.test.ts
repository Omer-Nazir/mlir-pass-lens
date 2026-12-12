import { describe, expect, it } from 'vitest';
import { tooltipText, wayTooltip } from '../../src/webview/tooltipText';

describe('tooltipText', () => {
  it('shows the summary, then each known type on its own line', () => {
    expect(
      tooltipText({
        summary: '%5:2 = scf.for %i = %a to %b step %c iter_args(%x = %y, %z = %w)',
        types: [
          { name: '%5#0', type: 'tensor<4x8xf32>' },
          { name: '%5#1', type: undefined },
          { name: '%5#2', type: 'index' },
        ],
      }),
    ).toBe(
      '%5:2 = scf.for %i = %a to %b step %c iter_args(%x = %y, %z = %w)\n\n%5#0 : tensor<4x8xf32>\n%5#2 : index',
    );
  });

  it('shows the summary alone when no type is known', () => {
    expect(tooltipText({ summary: 'func.return', types: [] })).toBe('func.return');
  });

  it('says what a click on an arrow does', () => {
    expect(wayTooltip({ expanded: [] }, 'producers')).toBe('Expand Producers');
    expect(wayTooltip({ expanded: ['consumers'] }, 'consumers')).toBe('Collapse Consumers');
  });
});
