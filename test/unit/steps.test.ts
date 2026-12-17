import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDumpFile } from '../../src/core/dump/loadSource';
import { runInTurns, runSteps, type Steps } from '../../src/core/steps';

/** Counts to `count`, each step taking a millisecond. */
function* counting(count: number, seen: number[]): Steps<number> {
  for (let i = 0; i < count; i++) {
    const end = performance.now() + 1;
    while (performance.now() < end);
    seen.push(i);
    yield;
  }
  return count;
}

describe('runInTurns', () => {
  it('gives the same result as running all steps at once', async () => {
    expect(runSteps(counting(3, []))).toBe(3);
    expect(await runInTurns(counting(3, []))).toBe(3);
  });

  it('lets timers run between steps', async () => {
    const seen: number[] = [];
    let seenByTimer = -1;
    setTimeout(() => (seenByTimer = seen.length), 0);
    await runInTurns(counting(50, seen));
    expect(seenByTimer).toBeGreaterThan(0);
    expect(seenByTimer).toBeLessThan(50);
  });

  it('stops once its signal is aborted', async () => {
    const seen: number[] = [];
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 0);
    await expect(runInTurns(counting(1000, seen), abort.signal)).rejects.toThrow(/abort/);
    expect(seen.length).toBeLessThan(1000);
  });
});

describe('loadDumpFile on a large file', () => {
  let dir: string;
  const path = () => join(dir, 'large.mlir');
  const OPS = 5000;
  const DUMPS = 40;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mlir-pass-lens-large-'));
    const ops = Array.from(
      { length: OPS },
      (_, i) => `  %${i} = arith.constant ${i} : index loc("model.mlir":${i}:3)\n`,
    ).join('');
    const dump = `// -----// IR Dump After CSE (cse) //----- //\nfunc.func @f() {\n${ops}  return\n}\n`;
    await writeFile(path(), dump.repeat(DUMPS));
  });
  afterAll(() => rm(dir, { recursive: true }));

  it('lets other work run many times while it splits and hashes the dumps', async () => {
    let turns = 0;
    let loading = true;
    const other = () => {
      turns++;
      if (loading) setTimeout(other, 5);
    };
    setTimeout(other, 5);
    const source = await loadDumpFile(path());
    loading = false;
    expect(source.dumps).toHaveLength(DUMPS);
    expect(new Set(source.dumps.map((d) => d.fingerprint)).size).toBe(1);
    // Reading the file gives turns too, but only a few.
    expect(turns).toBeGreaterThan(5);
  });

  it('rejects when aborted while loading', async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 30);
    await expect(loadDumpFile(path(), abort.signal)).rejects.toThrow(/abort/);
  });
});
