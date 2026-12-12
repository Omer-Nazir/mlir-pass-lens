import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

describe('third-party notices', () => {
  // The notice names the bundled version; an upgrade must update it with it.
  it('name the elkjs version that is bundled', () => {
    const elk = JSON.parse(read('node_modules/elkjs/package.json')) as { version: string };
    expect(read('THIRD_PARTY_NOTICES.md')).toContain(`## elkjs ${elk.version}`);
  });

  it('carry the full EPL-2.0 text', () => {
    expect(read('THIRD_PARTY_NOTICES.md')).toContain(read('node_modules/elkjs/LICENSE.md'));
  });

  it('ship in the package', () => {
    const shipped = read('.vscodeignore').split('\n');
    for (const file of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
      expect(shipped).toContain(`!${file}`);
    }
  });
});
