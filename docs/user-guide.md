# User guide

<!-- intro: owner orchestrator -->

## Contents

<!-- contents: owner orchestrator -->

## 1. Open a dump

MLIR Pass Lens reads the text MLIR prints when it dumps the IR around each pass: one
file that holds every dump, or a folder with a file per pass. It parses the text itself,
so no MLIR toolchain is needed.

### Make a dump

MLIR prints dumps to stderr, so send stderr to a file:

```sh
iree-compile model.mlir -o model.vmfb --mlir-print-ir-after-all --mlir-disable-threading --mlir-print-debuginfo --mlir-elide-elementsattrs-if-larger=16 2> dump.mlir
```

With `mlir-opt`, put the same flags after `input.mlir --pass-pipeline=...`. To write a
folder with one file per pass instead, add `--mlir-print-ir-tree-dir=out/ir`.

| Flag                                      | What it gives you                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| `--mlir-print-ir-after-all`               | A dump after every pass. Required.                                                    |
| `--mlir-disable-threading`                | Passes in the order they ran, not interleaved across functions.                       |
| `--mlir-print-ir-before-all`              | Before/After pairs, for _Diff Before / After_.                                        |
| `--mlir-print-ir-after-change`            | Skips passes that changed nothing: a smaller dump.                                    |
| `--mlir-print-ir-tree-dir=<dir>`          | One file per pass in a folder, with exact scopes. Open it with _Open Dump Folder…_.   |
| `--mlir-elide-elementsattrs-if-larger=16` | Keeps big constants (weights) out of the dump.                                        |
| `--mlir-print-debuginfo`                  | Adds `loc(...)`: _Previous Pass_ and _Next Pass_ match ops by it; diffs can strip it. |

_Show Dump Flags_ (Command Palette, or the "Making a dump? See which flags to use" link in
the empty pass list) opens this list with ready-made commands for `iree-compile` and
`mlir-opt`.

### What it reads

#### A single file

Each dump starts with a header line:

```
// -----// IR Dump After CSEPass: cse ('func.func' operation: @main) //----- //
```

- `Before` or `After`, then the pass's class name.
- The pass argument, written `: cse{options}` by current MLIR or `(cse)` by older
  versions. The options are kept and shown in the pass's tooltip.
- `Failed` after the class name, for a pass that failed (`CSEPass Failed: cse`).
- The op the pass ran on, its scope, in `('func.func' operation: @main)`. When the headers
  name no op, each dump's scope is worked out from the op it prints.

A header that can't be read is listed as `Unknown pass`. IR before the first header is
listed as `input`. Text in the file that isn't IR, such as diagnostics or the
`--mlir-timing` report, is set aside in a **Log** row at the end of the pass list; click
it to read the text.

If dumps for different ops of the same kind interleave, the run was threaded and the order
can't be trusted, and the extension says so once ([Loading](#loading)).

#### A tree folder

A tree folder is written by `--mlir-print-ir-tree-dir=<dir>`. Pick that folder (`ir/`
in the example) or its parent: the extension looks, at the folder you picked and one level
below, for a folder whose subfolders hold numbered `.mlir` files.

- Each folder is an op that passes ran on, named `<dialect>_<op>_<symbol>`: `util_func_mlp`
  is `util.func @mlp`, and `builtin_module_no-symbol-name` is a module without a symbol.
  Folders inside folders give the whole path down to the op. Op names lose their dots in
  folder names, so the op printed at the top of a file decides where the op name ends. A
  scope in a file's header line wins over its folder.
- Each file is one dump, named `<number>_<pass argument>.mlir`. A pass run inside another
  has a longer number: `102_137_canonicalize.mlir` ran inside
  `102_iree-op-pipeline-adaptor.mlir`. The pass argument comes from the header line, or
  from the file name when the file has no header.
- Files are listed by their numbers, compared one by one. Nested passes come before the pass
  that holds them, since its dump is written when it ends. That pass is a container (see
  [Unchanged passes and containers](#unchanged-passes-and-containers)).
- Files whose names don't follow the pattern come after the others, oldest first.

### Ways to open

| Where                                          | What is there                                                                                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The empty pass list                            | _Open Dump File…_, _Open Dump Folder…_, _Open Recent…_ when there are recent dumps, and _Open Current File_ when the active tab is an `.mlir` file on disk |
| The pass list's `…` menu, with a dump open     | _Open Dump File…_, _Open Dump Folder…_, _Open Recent Dump…_                                                                                                |
| Explorer, right-click → _MLIR Pass Lens_       | _Open Dump File…_ on a file, _Open Dump Folder…_ on a folder                                                                                               |
| An MLIR editor, right-click → _MLIR Pass Lens_ | _Open as Dump File_, for a file on disk that holds a dump header and isn't open already                                                                    |
| Command Palette                                | All of the above; _Open as Dump File_ opens the file in the active MLIR editor                                                                             |

![The MLIR Pass Lens view with no dump loaded: the open buttons and the dump flags link](images/guide/01-welcome.png)

Opening a dump that is open already reloads it. Only files on disk can be opened; anything
else (an unsaved editor, for example) gives `Only files on disk can be opened as dumps.`

### Open Recent

_Open Recent Dump…_ lists the last 10 dumps you opened, in any workspace, newest first. Each
shows a file or folder icon, its name and the folder it is in; type to filter by either.
The ✕ on an entry (_Remove from Recent_) takes it off the list. Choosing a dump that no
longer exists takes it off too, with
`<path> no longer exists; removed it from the recent list.` With an empty list the command
says `No recent dumps yet.`

![The Open Recent Dump picker, with the remove button on an entry](images/guide/02-open-recent.png)

### Loading

While a dump loads, a bar moves at the top of the pass list. If loading takes longer than
half a second, a notification says `Loading pass dumps from <name>…` as well, which you see
when the pass list is hidden.

| Message                                                                                          | Cause                                                           |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `No pass dumps found in <path>.`                                                                 | The file has no dump in it, or the folder holds no tree folder. |
| `Could not read <path>: <error>`                                                                 | The file or folder couldn't be read.                            |
| `Only files on disk can be opened as dumps.`                                                     | The editor's document isn't a file on disk.                     |
| `Dumps for different scopes interleave. Run with --mlir-disable-threading for a reliable order.` | The dump was made with threading on. Shown once per dump.       |

### Several dumps

Each open dump has a header row with its name, the icon your file icon theme gives it, and a
description such as `o2 · 1,234 passes · 8.6 MB`:

- the folders that tell it from another open dump with the same name (`o2` for
  `out/o2/ir` beside `out/o3/ir`), only when there is one;
- the number of passes, not counting the input and containers;
- the size, for a file.

Hover the header for the full path; click it to show the dump in the Explorer.

With one dump open, its header sits above the passes, and _Reload_ and _Close Dump_ are in
the title bar. With several, each header holds its dump's passes and can be collapsed, and
_Reload_ and _Close Dump_ are buttons on the header and in its right-click menu. From the
Command Palette they ask which dump. The filter, the grouping and _Show Unchanged Passes_
apply to every dump.

![Two dumps loaded, each header naming its distinguishing folder, with Reload and Close Dump buttons](images/guide/03-two-dumps.png)

_Reload_ reads the dump again and keeps the filter and, if it is still there, the selected
pass. _Close Dump_ also closes the tabs that show its passes, the diffs with them, and the
navigation views made from them.

### After a window reload

The dumps open in a window come back, in the same order, when the window reloads, and so
do their tabs. A dump that is gone from disk is left out without a message. A tab whose dump
changed on disk in the meantime shows the "no longer loaded" text below.

### Dump documents

Clicking a pass opens its IR in a read-only editor. The tab is named
`<pass> (After).mlir`, or `(Before)`. Its full path, which the breadcrumbs show, is

```
/<folder>/<dump>/<scope>/…/<pass> (After).mlir
```

the dump file or folder and the folder it is in, then the ops the pass ran on below the
top-level module, such as `/out/mlp.after.mlir/util.func @mlp/cse (After).mlir`. VS Code
uses those folders to tell apart tabs with the same name.

A dump document can show one of these lines instead of IR:

| Text                                                         | Why                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `// This dump belongs to a source that is no longer loaded.` | Its dump was closed, or changed on disk before the window reloaded.                                    |
| `// The operation was not found in this dump.`               | The op was to be cut out of a dump of an enclosing op ([Diff with Previous](#diffs)), and isn't there. |

_Save Pass As…_ writes what a dump document shows to a file. It is a button in the dump
editor's title bar and an item in a pass's right-click menu, where it saves the After, or
the Before when there is no After. The dialog starts beside the dump with the name
`<pass> (After).mlir`; afterwards `Saved <path>.` offers to open the file.

_Reveal in File_, in a pass's right-click menu, opens the dump file at the pass's header
line, or the pass's own file in a tree folder.

## 2. Pass list and diffs

### Legend: pass list icons

<!-- section 2: owner guide-a -->

## 3. Concepts

### Focus

<!-- 3 focus: owner guide-b -->

### Legend: roles and colours

<!-- 3 roles: owner guide-b -->

### Legend: levels

<!-- 3 levels: owner guide-b -->

### Legend: expanded and chain-end badges

<!-- 3 badges: owner guide-b -->

### Expand and collapse

<!-- 3 expand: owner guide-b -->

### Regions

<!-- 3 regions: owner guide-b -->

### Probe

<!-- 3 probe: owner guide-b -->

### Trace to Focus

<!-- 3 trace: owner guide-b -->

### Hide and unhide

<!-- 3 hide: owner guide-b -->

### Pin

<!-- 3 pin: owner guide-b -->

### Tags

<!-- 3 tags: owner guide-b -->

### Memory flow

<!-- 3 memory: owner guide-b -->

### Co-focus

<!-- 3 co-focus: owner guide-b -->

### Undo and redo

<!-- 3 undo: owner guide-b -->

### Reset, unfocus and new views

<!-- 3 reset: owner guide-b -->

### Narrowing a graph

<!-- 3 narrowing: owner guide-b -->

## 4. Navigation view

### Legend: line decorations

<!-- 4 decorations: owner guide-b -->

### Legend: inline text

<!-- 4 inline: owner guide-b -->

### Legend: scrollbar lanes

<!-- 4 scrollbar: owner guide-b -->

<!-- section 4 rest: owner guide-b -->

## 5. Graph view

### Legend: nodes

<!-- 5 nodes: owner guide-c -->

### Legend: node marks

<!-- 5 marks: owner guide-c -->

### Legend: lines

<!-- 5 lines: owner guide-c -->

<!-- section 5 rest: owner guide-c -->

## 6. Step through passes

<!-- section 6: owner guide-b -->

## 7. Reference

<!-- section 7: owner guide-a -->
