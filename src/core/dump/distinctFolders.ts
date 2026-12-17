/**
 * What tells paths with the same last name apart: for each path, the fewest
 * folders above it that no other such path has, `o2` for `/out/o2/ir`
 * beside `/out/o3/ir`. Empty for a name no other path has.
 */
export function distinctFolders(paths: readonly string[]): string[] {
  const split = paths.map((path) => path.split(/[/\\]/).filter(Boolean));
  const ending = (i: number, length: number) => split[i]!.slice(-length).join('/');
  return split.map((parts, i) => {
    const shared = (length: number) =>
      split.some((_, j) => j !== i && ending(j, length) === ending(i, length));
    let length = 1;
    while (length < parts.length && shared(length)) length++;
    return parts.slice(-length, -1).join('/');
  });
}
