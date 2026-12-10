import { describe, expect, it } from 'vitest';
import { extractOp } from '../../src/core/dump/extractOp';

const MODULE = `#map = affine_map<(d0) -> (d0)>
module {
  func.func private @helper(%a: f32) -> f32 {
    return %a : f32
  }
  func.func @main(%x: f32) -> f32 attributes {note = "a } brace"} {
    %0 = call @helper(%x) : (f32) -> f32
    return %0 : f32
  }
  hal.executable @ex {
    hal.executable.variant public @cpu target(#map) {
      builtin.module {
        func.func @main() {
          return
        }
      }
    }
  }
}
`;

describe('extractOp', () => {
  it('extracts and dedents an op by name and symbol', () => {
    expect(extractOp(MODULE, [{ opName: 'func.func', symbol: 'main' }])).toBe(
      [
        'func.func @main(%x: f32) -> f32 attributes {note = "a } brace"} {',
        '  %0 = call @helper(%x) : (f32) -> f32',
        '  return %0 : f32',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('does not match a symbol that is only a prefix', () => {
    expect(extractOp(MODULE, [{ opName: 'func.func', symbol: 'hel' }])).toBeUndefined();
  });

  it('follows a scope path through symbol-less ops', () => {
    const inner = extractOp(MODULE, [
      { opName: 'hal.executable', symbol: 'ex' },
      { opName: 'hal.executable.variant', symbol: 'cpu' },
      { opName: 'builtin.module', symbol: undefined },
      { opName: 'func.func', symbol: 'main' },
    ]);
    expect(inner).toBe('func.func @main() {\n  return\n}\n');
  });

  it('ignores symbol references and nested ops with the same name', () => {
    const text = [
      'module {',
      '  gpu.module @k {',
      '    func.func @main() {',
      '      gpu.return',
      '    }',
      '  }',
      '  func.func @g() attributes {callee = @main} {',
      '    return',
      '  }',
      '  func.func @main() {',
      '    return',
      '  }',
      '}',
    ].join('\n');
    expect(extractOp(text, [{ opName: 'func.func', symbol: 'main' }])).toBe(
      'func.func @main() {\n  return\n}\n',
    );
  });

  it('returns undefined when the op is missing', () => {
    expect(extractOp(MODULE, [{ opName: 'func.func', symbol: 'nope' }])).toBeUndefined();
  });
});
