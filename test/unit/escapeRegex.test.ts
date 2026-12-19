import { describe, expect, it } from 'vitest';
import { escapeRegex } from '../../src/core/escapeRegex';

describe('escapeRegex', () => {
  const special = '.*+?^${}()|[]\\';

  it('matches every special character as itself', () => {
    for (const ch of special) {
      expect(new RegExp(`^${escapeRegex(ch)}$`).test(ch)).toBe(true);
    }
    expect(new RegExp(`^${escapeRegex(special)}$`).test(special)).toBe(true);
  });

  it('matches nothing a special character would stand for', () => {
    expect(new RegExp(`^${escapeRegex('a.b')}$`).test('axb')).toBe(false);
    expect(new RegExp(`^${escapeRegex('a+')}$`).test('aa')).toBe(false);
    expect(new RegExp(`^${escapeRegex('[ab]')}$`).test('a')).toBe(false);
  });

  it('leaves plain text as it is', () => {
    expect(escapeRegex('torch.operator_name-1')).toBe('torch\\.operator_name-1');
  });
});
