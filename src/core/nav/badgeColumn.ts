/**
 * The column an op's badge is drawn at: before the last space of the line's
 * indentation, so that space keeps it apart from the op, and a click on the
 * badge lands on a column no click on the op's text does. Undefined on an
 * unindented line, which has no such space.
 */
export function badgeColumn(text: string): number | undefined {
  const indent = text.length - text.trimStart().length;
  return indent > 0 && indent < text.length ? indent - 1 : undefined;
}
