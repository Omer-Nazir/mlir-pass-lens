import type { Scope } from './header';

export interface ScopeInferenceInput {
  /** The op each dump prints, read from its first op line; undefined when there is none. */
  targets: readonly (Scope | undefined)[];
  /** Whether dump `index` holds an indented (nested) op with this name and, if given, symbol. */
  contains(index: number, scope: Scope): boolean;
}

const MODULE: Scope = { opName: 'builtin.module', symbol: undefined };

interface Frame {
  scope: Scope;
  /** The dump of this op nearest in time, for containment tests; none for an unseen top. */
  rep: number | undefined;
}

/**
 * Without module scope, a dump prints only the op its pass ran on and names
 * no scope. This rebuilds each dump's scope path, outermost first and
 * starting at the top-level op, from the order of the dumps.
 *
 * A pass that runs nested pipelines prints after them, so walking backwards
 * meets every op before the ops nested in it, like a pre-order walk. A stack
 * holds the ops entered so far: an op of a kind already on the stack is that
 * op again or its sibling; a new kind goes under the deepest op that holds
 * it, judged from that op's dump nearest in time. A symbol-less op of the
 * top-level kind (the module inside an executable) is the top-level op only
 * when it holds the op directly below the top.
 */
export function inferScopePaths(input: ScopeInferenceInput): Scope[][] {
  const { targets } = input;
  const top = targets.find((t) => t?.opName === MODULE.opName) ?? targets.find((t) => t) ?? MODULE;
  const stack: Frame[] = [{ scope: top, rep: undefined }];
  const holds = (frame: Frame, scope: Scope): boolean =>
    frame.rep === undefined || input.contains(frame.rep, scope);
  const paths: Scope[][] = new Array<Scope[]>(targets.length);

  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    if (!target) {
      paths[i] = [top];
      continue;
    }
    const below = stack[1];
    if (sameScope(target, top) && (!below || input.contains(i, below.scope))) {
      stack.length = 1;
      stack[0]!.rep = i;
      paths[i] = [top];
      continue;
    }

    const same = deepestOfKind(stack, target.opName);
    if (same > 0 && stack[same]!.scope.symbol === target.symbol) {
      stack.length = same + 1;
    } else {
      // A sibling of the op on the stack, or a new kind: either way it goes
      // under the deepest op that holds it.
      let parent = (same > 0 ? same : stack.length) - 1;
      while (parent > 0 && !holds(stack[parent]!, target)) parent--;
      stack.length = parent + 1;
      stack.push({ scope: target, rep: undefined });
    }
    stack[stack.length - 1]!.rep = i;
    paths[i] = stack.map((f) => f.scope);
  }
  return paths;
}

function deepestOfKind(stack: readonly Frame[], opName: string): number {
  for (let d = stack.length - 1; d > 0; d--) if (stack[d]!.scope.opName === opName) return d;
  return -1;
}

function sameScope(a: Scope, b: Scope): boolean {
  return a.opName === b.opName && a.symbol === b.symbol;
}
