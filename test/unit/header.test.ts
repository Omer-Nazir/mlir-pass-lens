import { describe, expect, it } from 'vitest';
import { isHeaderLine, parseHeader, scopeLabel, UNKNOWN_PASS } from '../../src/core/dump/header';

describe('isHeaderLine', () => {
  it('matches by prefix and suffix', () => {
    expect(isHeaderLine('// -----// IR Dump After CSEPass: cse //----- //')).toBe(true);
    expect(isHeaderLine('// -----// IR Dump After CSEPass: cse //----- //   ')).toBe(true);
    expect(isHeaderLine('// -----// IR Dump After garbage')).toBe(false);
    expect(isHeaderLine('  %0 = arith.addf %a, %b : f32')).toBe(false);
  });
});

describe('parseHeader', () => {
  it('parses the newer Name: arg style', () => {
    expect(parseHeader('// -----// IR Dump After CSEPass: cse //----- //')).toEqual({
      when: 'After',
      passName: 'CSEPass',
      passArg: 'cse',
      options: '',
      scope: undefined,
      failed: false,
    });
  });

  it('keeps options separately', () => {
    const h = parseHeader(
      '// -----// IR Dump After CanonicalizerPass: canonicalize{max-iterations=10 region-simplify=normal} //----- //',
    );
    expect(h.passArg).toBe('canonicalize');
    expect(h.options).toBe('{max-iterations=10 region-simplify=normal}');
  });

  it('handles nested braces in options', () => {
    const h = parseHeader(
      '// -----// IR Dump After AssignTargetDevicesPass: iree-hal-assign-target-devices{targetDevices={local}} //----- //',
    );
    expect(h.passArg).toBe('iree-hal-assign-target-devices');
    expect(h.options).toBe('{targetDevices={local}}');
  });

  it('parses the older Name (arg) style with a scope', () => {
    const h = parseHeader(
      "// -----// IR Dump Before Canonicalizer (canonicalize) ('func.func' operation: @main) //----- //",
    );
    expect(h).toEqual({
      when: 'Before',
      passName: 'Canonicalizer',
      passArg: 'canonicalize',
      options: '',
      scope: { opName: 'func.func', symbol: 'main' },
      failed: false,
    });
    expect(scopeLabel(h.scope)).toBe('func.func @main');
  });

  it('parses a scope without a symbol', () => {
    const h = parseHeader(
      "// -----// IR Dump After CSE (cse) ('builtin.module' operation) //----- //",
    );
    expect(h.scope).toEqual({ opName: 'builtin.module', symbol: undefined });
    expect(scopeLabel(h.scope)).toBe('builtin.module');
  });

  it('parses a scope suffix in the newer style', () => {
    const h = parseHeader(
      "// -----// IR Dump After CSEPass: cse ('func.func' operation: @f) //----- //",
    );
    expect(h.passArg).toBe('cse');
    expect(h.scope).toEqual({ opName: 'func.func', symbol: 'f' });
  });

  it('parses a header without scope as top-level', () => {
    const h = parseHeader('// -----// IR Dump After ConvertToLLVM (convert-to-llvm) //----- //');
    expect(h.passName).toBe('ConvertToLLVM');
    expect(h.passArg).toBe('convert-to-llvm');
    expect(h.scope).toBeUndefined();
  });

  it('detects Failed in both styles', () => {
    const old = parseHeader('// -----// IR Dump After SomePass Failed (some-pass) //----- //');
    expect(old).toMatchObject({ passName: 'SomePass', passArg: 'some-pass', failed: true });
    const newer = parseHeader('// -----// IR Dump After SomePass Failed: some-pass //----- //');
    expect(newer).toMatchObject({ passName: 'SomePass', passArg: 'some-pass', failed: true });
  });

  it('accepts namespaced class names', () => {
    const h = parseHeader(
      '// -----// IR Dump After mlir::iree_compiler::detail::OpPipelineAdaptorPass: iree-op-pipeline-adaptor //----- //',
    );
    expect(h.passName).toBe('mlir::iree_compiler::detail::OpPipelineAdaptorPass');
    expect(h.passArg).toBe('iree-op-pipeline-adaptor');
  });

  it('accepts class names with spaces inside brackets', () => {
    for (const name of [
      'mlir::iree_compiler::IREE::ARA::(anonymous namespace)::ConvertLinalgToARAPass',
      '(anonymous namespace)::FooPass',
      "mlir::`anonymous namespace'::FooPass",
      'mlir::{anonymous}::FooPass',
      'mlir::FooPass<mlir::(anonymous namespace)::A, B<int, 4>>',
    ]) {
      const parsed = { passName: name, passArg: 'foo', options: '{a=1 b=2}', failed: false };
      const scope = { opName: 'func.func', symbol: 'f' };
      const header = (text: string) => parseHeader(`// -----// IR Dump After ${text} //----- //`);
      expect(header(`${name}: foo{a=1 b=2}`)).toMatchObject(parsed);
      expect(header(`${name}: foo{a=1 b=2} ('func.func' operation: @f)`)).toMatchObject({
        ...parsed,
        scope,
      });
      expect(header(`${name} Failed: foo{a=1 b=2}`)).toMatchObject({ ...parsed, failed: true });
      expect(header(`${name} (foo)`)).toMatchObject({ passName: name, passArg: 'foo' });
    }
  });

  it('degrades to Unknown pass on unparseable headers', () => {
    for (const line of [
      '// -----// IR Dump Sideways Foo: bar //----- //',
      '// -----// IR Dump After Foo: two words //----- //',
      '// -----// IR Dump After Foo: bar{unbalanced //----- //',
      '// -----// IR Dump //----- //',
    ]) {
      expect(parseHeader(line).passName).toBe(UNKNOWN_PASS);
    }
    expect(parseHeader('// -----// IR Dump Before what is this //----- //').when).toBe('Before');
  });
});
