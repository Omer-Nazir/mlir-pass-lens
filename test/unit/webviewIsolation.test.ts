import { builtinModules } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEBVIEW = join(__dirname, '../../src/webview');
const NODE = new Set(builtinModules);

/** Module specifiers a file loads at run time; type-only imports are erased and don't count. */
function runtimeImports(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/^import\s+(?!type\s)[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]!);
}

function resolveTs(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  return [`${base}.ts`, join(base, 'index.ts')].find(existsSync);
}

describe('src/webview', () => {
  it('never loads the vscode module or a Node API, also through what it imports', () => {
    const offenders: string[] = [];
    const queue = readdirSync(WEBVIEW)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => join(WEBVIEW, f));
    const seen = new Set(queue);
    while (queue.length > 0) {
      const file = queue.pop()!;
      for (const specifier of runtimeImports(file)) {
        if (specifier === 'vscode' || specifier.startsWith('node:') || NODE.has(specifier)) {
          offenders.push(`${file}: ${specifier}`);
        } else if (specifier.startsWith('.')) {
          const target = resolveTs(file, specifier);
          if (target && !seen.has(target)) {
            seen.add(target);
            queue.push(target);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
    // The walk did reach shared code outside the folder.
    expect([...seen].some((f) => f.includes('/src/ui/nav/'))).toBe(true);
  });
});
