import type { Dump } from '../../src/core/dump/dump';
import type { When } from '../../src/core/dump/header';

/** Builds dumps for tests from compact specs like `After cse @f #abc`. */
export function makeDumps(
  specs: readonly {
    when?: When;
    arg: string;
    scope?: string;
    content?: string;
    container?: boolean;
    numberPath?: number[];
  }[],
): Dump[] {
  return specs.map((s, index) => ({
    index,
    header: {
      when: s.when ?? 'After',
      passName: s.arg.toUpperCase(),
      passArg: s.arg,
      options: '',
      scope: s.scope ? { opName: 'func.func', symbol: s.scope } : undefined,
      failed: false,
    },
    isInput: false,
    scopePath: s.scope ? [{ opName: 'func.func', symbol: s.scope }] : [],
    scopeKey: s.scope ? `func.func @${s.scope}` : '',
    numberPath: s.numberPath,
    isContainer: s.container ?? false,
    fingerprint: s.content ?? `content-${index}`,
    source: { kind: 'range', headerLine: index, body: [] },
  }));
}
