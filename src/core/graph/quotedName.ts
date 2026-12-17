import { stringLiteralEnd } from '../dump/stringLiteral';
import type { ScannedText } from '../ssa/statements';
import type { Op } from '../ssa/structure';
import { isRecord } from '../typeGuards';

/** Ops that wrap another by name, each with the attribute holding that name in the generic form. */
export type QuotedNameOps = ReadonlyMap<string, string>;

export const BUILT_IN_QUOTED_NAME_OPS: QuotedNameOps = new Map([
  ['torch.operator', 'name'],
  ['emitc.call_opaque', 'callee'],
  ['llvm.call_intrinsic', 'intrin'],
  ['pdl.operation', 'opName'],
  ['pdl_interp.create_operation', 'name'],
]);

/** The built-in ops with the user's over them; entries whose attribute isn't a name are left out. */
export function quotedNameOps(extra: unknown): QuotedNameOps {
  const ops = new Map(BUILT_IN_QUOTED_NAME_OPS);
  if (!isRecord(extra)) return ops;
  for (const [op, attribute] of Object.entries(extra)) {
    if (typeof attribute === 'string' && /^[A-Za-z_][\w$.-]*$/.test(attribute)) {
      ops.set(op, attribute);
    }
  }
  return ops;
}

/** The results, then the op's name as printed: the custom form can leave out its dialect. */
const CUSTOM = /^\s*(?:%[^=]*=\s*)?[A-Za-z_][\w.$]*\s*"/;
/** The results, then the op's name quoted. */
const GENERIC = /^\s*(?:%[^=]*=\s*)?"/;

/**
 * The name a listed op wraps, as written between its quotes: the string after
 * the op's name when its operands follow (`torch.operator "onnx.Relu"(%0)`),
 * or in the generic form the listed attribute (`<{name = "onnx.Relu"}>`).
 * A string not followed by operands is a value of the op, not a name.
 */
export function quotedName(scanned: ScannedText, op: Op, ops: QuotedNameOps): string | undefined {
  const attribute = ops.get(op.name);
  if (attribute === undefined) return undefined;
  // Strings can't span lines, and blanked lines keep their columns: one offset fits both.
  const lines = scanned.lines.slice(op.startLine, op.headerEndLine + 1).join('\n');
  const clean = scanned.clean.slice(op.startLine, op.headerEndLine + 1).join('\n');

  const custom = CUSTOM.exec(clean);
  if (custom) {
    const open = custom[0].length - 1;
    const close = stringLiteralEnd(lines, open);
    if (!/^\s*\(/.test(clean.slice(close + 1))) return undefined;
    return literal(lines, open, close);
  }
  if (!GENERIC.test(clean)) return undefined;
  // A dictionary entry, so not the end of a longer name or a nested value's key.
  const entry = new RegExp(`[{,]\\s*${escape(attribute)}\\s*=\\s*"`).exec(clean);
  if (!entry) return undefined;
  const open = entry.index + entry[0].length - 1;
  return literal(lines, open, stringLiteralEnd(lines, open));
}

/** What is between the quotes; nothing for an empty or unclosed string. */
function literal(text: string, open: number, close: number): string | undefined {
  if (close >= text.length || close === open + 1) return undefined;
  const inside = text.slice(open + 1, close);
  return inside.includes('\n') ? undefined : inside;
}

function escape(text: string): string {
  return text.replace(/[.$]/g, '\\$&');
}
