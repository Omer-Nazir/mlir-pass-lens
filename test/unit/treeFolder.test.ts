import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scopeLabel } from '../../src/core/dump/header';
import {
  buildTreeDumps,
  compareNumberPaths,
  parseScopeFolder,
  parseTreeFileName,
  type TreeFileInfo,
} from '../../src/core/dump/treeFolder';
import { findTreeRoot, readTreeFiles } from '../../src/core/dump/treeFolderReader';
import { FIXTURES } from './fixture';

const OUT = join(FIXTURES, 'tree/out');
const IR = join(OUT, 'ir');

function file(relPath: string, firstLine = '', mtimeMs = 0): TreeFileInfo {
  return { relPath, mtimeMs, firstLine, firstOpLine: undefined, bodyStart: 0, fingerprint: '' };
}

describe('parseTreeFileName', () => {
  it('reads number paths and the pass argument', () => {
    expect(parseTreeFileName('161_2_5_11_87_cse.mlir')).toEqual({
      numberPath: [161, 2, 5, 11, 87],
      passArg: 'cse',
    });
    expect(parseTreeFileName('0042_canonicalize.mlir')).toEqual({
      numberPath: [42],
      passArg: 'canonicalize',
    });
    expect(parseTreeFileName('3-symbol-dce.mlir')).toEqual({
      numberPath: [3],
      passArg: 'symbol-dce',
    });
    expect(parseTreeFileName('notes.mlir')).toBeUndefined();
  });
});

describe('compareNumberPaths', () => {
  it('compares numerically, element by element', () => {
    expect(compareNumberPaths([9], [10])).toBeLessThan(0);
    expect(compareNumberPaths([2, 10], [2, 9])).toBeGreaterThan(0);
  });
  it('puts the nested (longer) path before its prefix', () => {
    expect(compareNumberPaths([156, 0, 1], [156])).toBeLessThan(0);
    expect(compareNumberPaths([156], [156, 0, 1])).toBeGreaterThan(0);
  });
});

describe('parseScopeFolder', () => {
  it('decodes folder names', () => {
    expect(parseScopeFolder('builtin_module_no-symbol-name', undefined)).toEqual({
      opName: 'builtin.module',
      symbol: undefined,
    });
    expect(parseScopeFolder('func_func_matmul', undefined)).toEqual({
      opName: 'func.func',
      symbol: 'matmul',
    });
    expect(parseScopeFolder('util_func__matmul', undefined)).toEqual({
      opName: 'util.func',
      symbol: '_matmul',
    });
  });
  it('uses the printed op to split multi-dot op names', () => {
    expect(
      parseScopeFolder(
        'hal_executable_variant_embedded_elf_x86_64',
        'hal.executable.variant public @embedded_elf_x86_64 target(#t) {',
      ),
    ).toEqual({ opName: 'hal.executable.variant', symbol: 'embedded_elf_x86_64' });
    expect(parseScopeFolder('builtin_module_no-symbol-name', 'module {')).toEqual({
      opName: 'builtin.module',
      symbol: undefined,
    });
  });
});

describe('buildTreeDumps', () => {
  it('orders nested dumps before their parent and marks containers', () => {
    const dumps = buildTreeDumps([
      file('m/2_iree-op-pipeline-adaptor.mlir'),
      file('m/f/2_1_cse.mlir'),
      file('m/10_x.mlir'),
      file('m/f/2_0_canonicalize.mlir'),
      file('m/9_y.mlir'),
      file('m/f/2_0_canonicalize.mlir'.replace('f/', 'g/')),
    ]);
    expect(dumps.map((d) => d.relPath)).toEqual([
      'm/f/2_0_canonicalize.mlir',
      'm/g/2_0_canonicalize.mlir',
      'm/f/2_1_cse.mlir',
      'm/2_iree-op-pipeline-adaptor.mlir',
      'm/9_y.mlir',
      'm/10_x.mlir',
    ]);
    expect(dumps.filter((d) => d.isContainer).map((d) => d.relPath)).toEqual([
      'm/2_iree-op-pipeline-adaptor.mlir',
    ]);
  });

  it('puts unmatched files last, by modification time', () => {
    const dumps = buildTreeDumps([
      file('m/late.mlir', '', 200),
      file('m/1_a.mlir', '', 300),
      file('m/early.mlir', '', 100),
    ]);
    expect(dumps.map((d) => d.relPath)).toEqual(['m/1_a.mlir', 'm/early.mlir', 'm/late.mlir']);
  });

  it('lets the header win over the file name and folder', () => {
    const [dump] = buildTreeDumps([
      file(
        'builtin_module_no-symbol-name/func_func_main/5_cse.mlir',
        "// -----// IR Dump Before CSE (cse) ('func.func' operation: @other) //----- //",
      ),
    ]);
    expect(dump!.header.when).toBe('Before');
    expect(dump!.header.passName).toBe('CSE');
    expect(scopeLabel(dump!.header.scope)).toBe('func.func @other');
  });

  it('uses the header scope for a file in the root folder', () => {
    const [dump] = buildTreeDumps([
      file(
        '3_cse.mlir',
        "// -----// IR Dump After CSE (cse) ('func.func' operation: @f) //----- //",
      ),
    ]);
    expect(dump!.scopePath.map(scopeLabel)).toEqual(['func.func @f']);
  });

  it('falls back to the folder path for scope and the file name for the argument', () => {
    const [dump] = buildTreeDumps([
      file('builtin_module_no-symbol-name/func_func_main/5_cse.mlir', 'func.func @main() {'),
    ]);
    expect(dump!.header.passArg).toBe('cse');
    expect(dump!.bodyStart).toBe(0);
    expect(scopeLabel(dump!.header.scope)).toBe('func.func @main');
    expect(dump!.scopePath.map(scopeLabel)).toEqual(['builtin.module', 'func.func @main']);
  });
});

describe('tree folder on disk', () => {
  it('accepts the ir folder or its parent', async () => {
    expect(await findTreeRoot(IR)).toBe(IR);
    expect(await findTreeRoot(OUT)).toBe(IR);
    expect(await findTreeRoot(join(FIXTURES, 'single'))).toBeUndefined();
  });

  it('reads files into ordered dumps with scopes and containers', async () => {
    const dumps = buildTreeDumps(await readTreeFiles(IR));
    const m = 'builtin_module_no-symbol-name';
    expect(dumps.map((d) => d.relPath)).toEqual([
      `${m}/0_iree-auto-input-conversion.mlir`,
      `${m}/1_iree-import-public.mlir`,
      `${m}/func_func_main/2_0_canonicalize.mlir`,
      `${m}/func_func_main/2_1_cse.mlir`,
      `${m}/2_iree-op-pipeline-adaptor.mlir`,
      `${m}/3-symbol-dce.mlir`,
      `${m}/hal_executable_ex/hal_executable_variant_embedded_elf_x86_64/10_0_1_iree-codegen-create-dispatch-config.mlir`,
      `${m}/hal_executable_ex/10_1_iree-hal-configure-executables.mlir`,
      `${m}/notes.mlir`,
    ]);
    const byName = (s: string) => dumps.find((d) => d.relPath.includes(s))!;
    expect(byName('3-symbol-dce').header.when).toBe('Before');
    expect(byName('2_iree-op').isContainer).toBe(true);
    expect(byName('10_1_').isContainer).toBe(false);
    expect(scopeLabel(byName('10_0_1').header.scope)).toBe(
      'hal.executable.variant @embedded_elf_x86_64',
    );
    expect(byName('notes').numberPath).toBeUndefined();
  });
});
