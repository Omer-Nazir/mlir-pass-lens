/** Op names in graph labels stay this short; the hover shows them whole. */
export const OP_NAME_LIMIT = 24;
/** Characters kept from the start: enough to tell the dialect. The rest of the room goes to the end, the op's own name. */
const HEAD = 8;

/**
 * An op name as a graph label shows it: whole when short, else its start
 * and end around an ellipsis (`iree_ten…e_barrier.start`).
 */
export function shortOpName(name: string, limit = OP_NAME_LIMIT): string {
  if (name.length <= limit) return name;
  const head = Math.min(HEAD, Math.floor((limit - 1) / 2));
  return `${name.slice(0, head)}…${name.slice(name.length - (limit - 1 - head))}`;
}
