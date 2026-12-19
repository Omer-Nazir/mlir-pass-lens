# Open a dump

A pass dump is the IR MLIR prints around each pass of a compile: one file that holds every
dump, or a folder with a file per pass. MLIR Pass Lens reads the text itself, so it needs no
MLIR toolchain.

You don't need a dump to look at a value: a navigation view or a graph opens on any MLIR
file ([Open a view](navigation-view.md#open-a-view)).

[User guide](../user-guide.md) › Open a dump

## Contents

- [Ways to open](#ways-to-open)
- [Open Recent](#open-recent)
- [Several dumps](#several-dumps)
- [Reload and close](#reload-and-close)
- [Dump documents](#dump-documents)
- [Make a dump](#make-a-dump)
- [What a dump must look like](#what-a-dump-must-look-like)

## Ways to open

Click the MLIR Pass Lens icon ![MLIR Pass Lens](../images/icons/passes.svg) in the activity
bar. With no dump open, the pass list offers:

- **_Open Current File_**, when the editor holds an `.mlir` file on disk.
- **![Open Dump File](../images/icons/go-to-file.svg) _Open Dump File…_** picks a file.
- **![Open Dump Folder](../images/icons/folder-opened.svg) _Open Dump Folder…_** picks a tree
  folder ([what a dump must look like](#what-a-dump-must-look-like)).
- **![Open Recent Dump](../images/icons/history.svg) _Open Recent…_**, when you have opened
  dumps before ([Open Recent](#open-recent)).

![The MLIR Pass Lens view with no dump loaded: the open buttons and the help links](../images/guide/01-welcome.png)

There are other ways too:

- With a dump open, the same commands are in the pass list's `…` menu.
- In the Explorer, right-click a file or folder and choose _MLIR Pass Lens_ › _Open Dump
  File…_ or _Open Dump Folder…_.
- In an MLIR editor, right-click and choose _MLIR Pass Lens_ › _Open as Dump File_. It shows
  for a file on disk that holds a dump header and isn't open already.
- All of them are in the Command Palette, under _MLIR Pass Lens_.

Opening a dump that is open already reloads it. Only files on disk can be opened as dumps,
not unsaved editors.

While a dump loads, a bar moves at the top of the pass list. If a dump can't be opened, a
message says why ([Messages](reference.md#messages)).

## Open Recent

_Open Recent Dump…_ lists the last 10 dumps you opened, in any workspace, newest first. Type
to filter by name or folder. The ✕ on an entry takes it off the list. A dump that no longer
exists is taken off when you choose it.

![The Open Recent Dump picker, with the remove button on an entry](../images/guide/02-open-recent.png)

## Several dumps

You can open several dumps at once, for example the same model compiled two ways. Each
dump gets a header row in the pass list, with a description such as
`o2 · 1,234 passes · 8.6 MB`:

- the folder that tells it apart from another open dump with the same name, if there is one
  (`o2` for `out/o2/ir` beside `out/o3/ir`);
- the number of passes, not counting the input and containers;
- the size, for a file.

Hover the header for the full path, or click it to show the dump in the Explorer. With
several dumps open, each header can be collapsed, and has its own _Reload_ and _Close Dump_
buttons. The filter, the grouping and _Show Unchanged Passes_ apply to every dump.

To compare passes from two dumps, see [Diffs](pass-list.md#diffs).

![Two dumps loaded, each header naming its distinguishing folder, with Reload and Close Dump buttons](../images/guide/03-two-dumps.png)

## Reload and close

- **![Reload](../images/icons/refresh.svg) _Reload_** reads the dump again. It keeps the
  filter and, if it is still there, the selected pass.
- **![Close Dump](../images/icons/close.svg) _Close Dump_** closes the dump, with the tabs that
  show its passes, their diffs and the navigation views made from them.

With one dump open, both are in the pass list's title bar. With several, they are on each
header and in its right-click menu. From the Command Palette they ask which dump.

When the window reloads, the open dumps come back in the same order, with their tabs. A dump
that is gone from disk is left out.

## Dump documents

Click a pass to open its IR in a read-only editor, called a dump document. The tab is named
`<pass> (After).mlir`, or `(Before)`. The breadcrumbs show the dump and the ops the pass ran
on, such as `mlp.after.mlir › util.func @mlp › cse (After).mlir`.

- **![Save Pass As](../images/icons/save-as.svg) _Save Pass As…_** writes the pass's IR to a
  file. It is in the dump document's title bar and in a pass's right-click menu.
- **_Reveal in File_**, in a pass's right-click menu, opens the dump file at the pass's header
  line, or the pass's own file in a tree folder.

<details><summary>Details</summary>

- _Save Pass As…_ from the pass list saves the After, or the Before when there is no After.
  The dialog starts beside the dump. Afterwards you can open the saved file.
- A dump document whose dump was closed, or changed on disk before the window reloaded, shows
  `// This dump belongs to a source that is no longer loaded.`

</details>

## Make a dump

MLIR prints dumps to stderr, so send stderr to a file:

```sh
iree-compile model.mlir -o model.vmfb \
  --mlir-print-ir-after-all --mlir-disable-threading \
  --mlir-print-debuginfo --mlir-elide-elementsattrs-if-larger=16 \
  2> dump.mlir
```

With `mlir-opt`, put the same flags after `input.mlir --pass-pipeline=...`.

| Flag                                      | What it gives you                                                |
| ----------------------------------------- | ---------------------------------------------------------------- |
| `--mlir-print-ir-after-all`               | A dump after every pass. Required.                               |
| `--mlir-disable-threading`                | The passes in the order they ran.                                |
| `--mlir-print-debuginfo`                  | Locations, so stepping between passes can follow ops by them.    |
| `--mlir-elide-elementsattrs-if-larger=16` | Keeps big constants, such as weights, out of the dump.           |
| `--mlir-print-ir-before-all`              | A Before for each pass too, for _Diff Before / After_.           |
| `--mlir-print-ir-after-change`            | Skips passes that changed nothing: a smaller dump.               |
| `--mlir-print-ir-tree-dir=<dir>`          | A folder with a file per pass. Open it with _Open Dump Folder…_. |

![Show Dump Flags](../images/icons/lightbulb.svg) _Show Dump Flags_, in the Command Palette
or as the _Dump flags to use_ link in the empty pass list, opens this list with ready-made
commands for `iree-compile` and `mlir-opt`.

## What a dump must look like

You don't need to read this to use the extension. It says how files and folders are read,
for when a dump doesn't look right.

<details><summary>A single file</summary>

Each dump starts with a header line:

```
// -----// IR Dump After CSEPass: cse ('func.func' operation: @main) //----- //
```

- `Before` or `After`, then the pass's class name, then `Failed` for a pass that failed.
- The pass argument: `: cse{options}` in current MLIR, `(cse)` in older versions. The options
  show in the pass's tooltip.
- The op the pass ran on, its scope: `('func.func' operation: @main)`. When a header names no
  op, the scope is worked out from the op the dump prints.

A header that can't be read is listed as `Unknown pass`. IR before the first header is
listed as `input`. Text that isn't IR, such as diagnostics or a `--mlir-timing` report, goes
in a **Log** row at the end of the pass list; click it to read the text.

If dumps for different ops interleave, the run was threaded and the order can't be trusted.
The extension says so once.

</details>

<details><summary>A tree folder</summary>

`--mlir-print-ir-tree-dir=<dir>` writes a tree folder. Open that folder or its parent: the
extension looks there and one level below for a folder whose subfolders hold numbered
`.mlir` files.

- Each folder is an op that passes ran on, named `<dialect>_<op>_<symbol>`: `util_func_mlp`
  is `util.func @mlp`, and `builtin_module_no-symbol-name` is a module without a symbol.
  Folders inside folders give the path down to the op. A scope in a file's header wins over
  its folder.
- Each file is one dump, named `<number>_<pass argument>.mlir`. A pass run inside another has
  a longer number: `102_137_canonicalize.mlir` ran inside `102_iree-op-pipeline-adaptor.mlir`.
- Files are listed by their numbers. Nested passes come before the pass that holds them, as
  its dump is written when it ends. That pass is a
  [container](pass-list.md#unchanged-passes-and-containers).
- Files whose names don't follow the pattern come last, oldest first.

</details>
