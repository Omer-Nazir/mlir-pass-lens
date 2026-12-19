import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_QUOTED_NAME_OPS,
  quotedName,
  quotedNameOps,
} from '../../src/core/graph/quotedName';
import { parseStructure } from '../../src/core/ssa/structure';
import { fixtureBytes } from './fixture';

/** Each op's quoted name, by its first line. */
function names(text: string, ops = BUILT_IN_QUOTED_NAME_OPS): (string | undefined)[] {
  const structure = parseStructure(text);
  return structure.ops
    .filter((op) => op.block.region.owner !== undefined)
    .map((op) => quotedName(structure.scanned, op, ops));
}

function body(...lines: string[]): string {
  return ['func.func @f() {', ...lines, '}'].join('\n');
}

describe('quotedName', () => {
  it('reads the string after the op name when the operands follow', () => {
    const text = new TextDecoder().decode(fixtureBytes('nav/quoted.mlir'));
    expect(names(text)).toEqual([
      'onnx.DequantizeLinear',
      'onnx.Relu',
      'onnx.Relu',
      'onnx.DynamicQuantizeLinear',
      undefined,
      'onnx.QuantizeLinear',
      undefined,
    ]);
  });

  it('reads each built-in op in both forms', () => {
    expect(
      names(
        body(
          'emitc.call_opaque "printf"(%a) : (i32) -> ()',
          '"emitc.call_opaque"(%a) <{callee = "printf"}> : (i32) -> ()',
          '%0 = llvm.call_intrinsic "llvm.fabs.f32"(%a) : (f32) -> f32',
          '%1 = "llvm.call_intrinsic"(%a) <{fastmathFlags = #llvm.fastmath<none>, intrin = "llvm.fabs.f32"}> : (f32) -> f32',
          '%2 = pdl.operation "foo.op"(%v : !pdl.value)',
          '%3 = "pdl.operation"(%v) <{attributeValueNames = [], opName = "foo.op"}> : (!pdl.value) -> !pdl.operation',
          '%4 = pdl_interp.create_operation "foo.op"(%v : !pdl.value)',
          '%5 = "pdl_interp.create_operation"(%v) <{inputAttributeNames = [], name = "foo.op"}> : (!pdl.value) -> !pdl.operation',
        ),
      ),
    ).toEqual([
      'printf',
      'printf',
      'llvm.fabs.f32',
      'llvm.fabs.f32',
      'foo.op',
      'foo.op',
      'foo.op',
      'foo.op',
    ]);
  });

  it('reads an op printed without its dialect inside its own', () => {
    const text = [
      'pdl.pattern : benefit(1) {',
      '  %0 = operand',
      '  %1 = operation "foo.op"(%0 : !pdl.value)',
      '}',
    ].join('\n');
    expect(names(text)).toEqual([undefined, 'foo.op']);
  });

  it('leaves out ops that are not listed, however they are written', () => {
    expect(
      names(
        body(
          'emitc.verbatim "#pragma once"',
          '"emitc.verbatim"() <{value = "#pragma once"}> : () -> ()',
          'gpu.printf "x=%d", %a : i32',
          'my.wrap "inner"(%a) : (i32) -> ()',
        ),
      ),
    ).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('reads an op added to the list', () => {
    const ops = quotedNameOps({
      ...Object.fromEntries(BUILT_IN_QUOTED_NAME_OPS),
      'my.wrap': 'callee',
    });
    expect(
      names(
        body(
          'my.wrap "inner"(%a) : (i32) -> ()',
          '"my.wrap"(%a) <{callee = "inner"}> : (i32) -> ()',
        ),
        ops,
      ),
    ).toEqual(['inner', 'inner']);
  });

  it('reads an attribute whose name has characters special in a pattern', () => {
    const ops = new Map([['my.wrap', 'na(me+']]);
    expect(
      names(
        body(
          '"my.wrap"(%a) <{na(me+ = "inner"}> : (i32) -> ()',
          '"my.wrap"(%a) <{naame = "other"}> : (i32) -> ()',
        ),
        ops,
      ),
    ).toEqual(['inner', undefined]);
  });

  it('needs the operands right after the string', () => {
    expect(
      names(
        body(
          'torch.operator "onnx.Relu" %0 : !torch.vtensor<[4],f32>',
          '%1 = torch.operator "onnx.Relu" : () -> ()',
        ),
      ),
    ).toEqual([undefined, undefined]);
  });

  it('reads the generic form only from a whole dictionary entry', () => {
    expect(
      names(
        body(
          '"torch.operator"(%0) <{other_name = "x", name = "onnx.Relu"}> : (f32) -> f32',
          '"torch.operator"(%0) <{named = "x"}> : (f32) -> f32',
          '"torch.operator"(%0) <{note = "name = \\"x\\""}> : (f32) -> f32',
        ),
      ),
    ).toEqual(['onnx.Relu', undefined, undefined]);
  });

  it('reads the custom form only from its own string, not an attribute', () => {
    expect(names(body('torch.operator(%0) {name = "onnx.Relu"} : (f32) -> f32'))).toEqual([
      undefined,
    ]);
  });

  it('reads a header that wraps over lines', () => {
    expect(
      names(
        body(
          '%0 = torch.operator "onnx.Relu"(',
          '    %a) : (f32) -> f32',
          '%1 = "torch.operator"(%a) <{',
          '    name = "onnx.Relu"}> : (f32) -> f32',
        ),
      ),
    ).toEqual(['onnx.Relu', 'onnx.Relu']);
  });

  it('keeps escapes as written', () => {
    expect(names(body('torch.operator "a\\"b"(%a) : (f32) -> f32'))).toEqual(['a\\"b']);
  });

  it('gives nothing for an empty or unclosed string', () => {
    expect(
      names(
        body(
          'torch.operator ""(%a) : (f32) -> f32',
          'torch.operator "onnx.Relu(%a) : (f32) -> f32',
          '"torch.operator"(%a) <{name = "onnx.Relu}> : (f32) -> f32',
        ),
      ),
    ).toEqual([undefined, undefined, undefined]);
  });
});

describe('quotedNameOps', () => {
  /** The setting as read: the built-in ops, with the user's merged over them. */
  const merged = (user: Record<string, unknown>) => ({
    ...Object.fromEntries(BUILT_IN_QUOTED_NAME_OPS),
    ...user,
  });

  it('reads ops added to the built-in ones, and their attribute replaced', () => {
    const ops = quotedNameOps(merged({ 'my.wrap': 'callee', 'torch.operator': 'op_name' }));
    expect(ops.get('my.wrap')).toBe('callee');
    expect(ops.get('torch.operator')).toBe('op_name');
    expect(ops.get('emitc.call_opaque')).toBe('callee');
  });

  it('leaves out an op set to null', () => {
    const ops = quotedNameOps(merged({ 'torch.operator': null }));
    expect(ops.has('torch.operator')).toBe(false);
    expect(ops.size).toBe(BUILT_IN_QUOTED_NAME_OPS.size - 1);
    const text = new TextDecoder().decode(fixtureBytes('nav/quoted.mlir'));
    expect(names(text, ops).every((name) => name === undefined)).toBe(true);
  });

  it('leaves out entries that are not attribute names', () => {
    const ops = quotedNameOps({ a: 1, b: '', c: 'x = "y"', d: { e: 'f' }, g: 'ok' });
    expect([...ops]).toEqual([['g', 'ok']]);
  });

  it('gives the built-in ops for a setting that is not a list of ops', () => {
    for (const setting of [undefined, null, 'x', [], [['my.wrap', 'callee']]]) {
      expect(quotedNameOps(setting)).toEqual(BUILT_IN_QUOTED_NAME_OPS);
    }
  });
});
