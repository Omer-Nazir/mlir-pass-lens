import { type DumpHeader, type Scope, scopeLabel } from './header';
import type { TextRange } from './textRange';

/** Where a dump's text lives: a range of a single file, or a file in a tree folder. */
export type DumpSource =
  | { kind: 'range'; headerLine: number; body: TextRange[] }
  | { kind: 'file'; relPath: string; hasHeaderLine: boolean };

export interface Dump {
  /** Position in execution order. */
  index: number;
  header: DumpHeader;
  /** The IR before the first header of a single file (entry 0). */
  isInput: boolean;
  /** Enclosing scopes, outermost first; empty for the top-level operation. */
  scopePath: Scope[];
  /** Identity of the scope: dumps with equal keys ran on the same op. */
  scopeKey: string;
  /** Tree-folder number path, if any. */
  numberPath: number[] | undefined;
  /** Its number path is a proper prefix of another dump's. */
  isContainer: boolean;
  /** Normalised content hash, for unchanged detection. */
  fingerprint: string;
  source: DumpSource;
}

export const INPUT_HEADER: DumpHeader = {
  when: 'After',
  passName: 'Input',
  passArg: 'input',
  options: '',
  scope: undefined,
  failed: false,
};

export function scopePathKey(scopePath: readonly Scope[]): string {
  return scopePath.map(scopeLabel).join(' > ');
}
