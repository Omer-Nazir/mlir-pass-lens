/** Op names in graph labels stay this short; the hover shows them whole. */
export const OP_NAME_LIMIT = 24;

/**
 * An op name as a graph label shows it: whole when short, else its end
 * after an ellipsis, from a `.` when one leaves a whole part that fits
 * (`…compute_barrier.start`).
 */
export function shortOpName(name: string, limit = OP_NAME_LIMIT): string {
  if (name.length <= limit) return name;
  const room = limit - 1;
  const tail = name.slice(name.length - room);
  const dot = tail.indexOf('.');
  // A part cut short reads as a different word: start at the next part when there is one.
  return `…${dot >= 0 && dot < tail.length - 1 ? tail.slice(dot + 1) : tail}`;
}
