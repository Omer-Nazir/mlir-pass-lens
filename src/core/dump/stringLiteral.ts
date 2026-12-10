/** Index of the `"` that closes the string literal opening at `open`, honouring escapes. */
export function stringLiteralEnd(line: string, open: number): number {
  let i = open + 1;
  while (i < line.length && line[i] !== '"') i += line[i] === '\\' ? 2 : 1;
  return i;
}
