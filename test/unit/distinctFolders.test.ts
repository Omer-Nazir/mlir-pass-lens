import { describe, expect, it } from 'vitest';
import { distinctFolders } from '../../src/core/dump/distinctFolders';

describe('distinctFolders', () => {
  it('is empty for a name no other path has', () => {
    expect(distinctFolders(['/out/a.mlir', '/out/b.mlir'])).toEqual(['', '']);
    expect(distinctFolders(['/out/ir'])).toEqual(['']);
  });

  it('gives as many folders as it takes to tell the same names apart', () => {
    expect(distinctFolders(['/out/o2/ir', '/out/o3/ir', '/out/dump.mlir'])).toEqual([
      'o2',
      'o3',
      '',
    ]);
    expect(distinctFolders(['/a/x/ir', '/b/x/ir', '/b/y/ir'])).toEqual(['a/x', 'b/x', 'y']);
  });

  it('gives up at the root of the shorter path', () => {
    expect(distinctFolders(['/ir', '/a/ir'])).toEqual(['', 'a']);
  });

  it('splits Windows paths', () => {
    expect(distinctFolders(['C:\\o2\\ir', 'C:\\o3\\ir'])).toEqual(['o2', 'o3']);
  });
});
