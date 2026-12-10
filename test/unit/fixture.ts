import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FIXTURES = join(__dirname, '../fixtures');

export function fixtureBytes(relativePath: string): Uint8Array {
  return readFileSync(join(FIXTURES, relativePath));
}
