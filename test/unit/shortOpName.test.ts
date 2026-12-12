import { describe, expect, it } from 'vitest';
import { shortOpName } from '../../src/core/graph/shortOpName';

describe('shortOpName', () => {
  it('keeps a short name whole', () => {
    expect(shortOpName('flow.dispatch.workgroups')).toBe('flow.dispatch.workgroups');
  });

  it('keeps the end of a long one, from the first whole part that fits', () => {
    expect(shortOpName('iree_tensor_ext.compute_barrier.start')).toBe('…compute_barrier.start');
    expect(shortOpName('hal.interface.binding.subspan')).toBe('…binding.subspan');
  });

  it('cuts a last part too long to fit at the limit', () => {
    expect(shortOpName('iree_tensor_ext.dispatch.workgroup_count_from_slice')).toBe(
      '…kgroup_count_from_slice',
    );
    expect(shortOpName('abcdefghij', 5)).toBe('…ghij');
  });
});
