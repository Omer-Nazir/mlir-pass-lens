import { describe, expect, it } from 'vitest';
import { OP_NAME_LIMIT, shortOpName } from '../../src/core/graph/shortOpName';

describe('shortOpName', () => {
  it('keeps a short name whole', () => {
    expect(shortOpName('flow.dispatch.workgroups')).toBe('flow.dispatch.workgroups');
  });

  it('cuts a long one in the middle, keeping its start and its end', () => {
    const short = shortOpName('iree_tensor_ext.compute_barrier.start');
    expect(short).toBe('iree_ten…e_barrier.start');
    expect(short).toHaveLength(OP_NAME_LIMIT);
    expect(shortOpName('hal.interface.binding.subspan')).toBe('hal.inte…binding.subspan');
  });

  it('fits any limit', () => {
    expect(shortOpName('abcdefghij', 5)).toBe('ab…ij');
  });
});
