# User guide

Everything MLIR Pass Lens does, feature by feature. For a first look, follow the
[tutorial](tutorial.md) instead; for a short overview, read the [README](../README.md).

Each symbol, colour and line style is explained once, in a section headed "Legend", and
the other sections link to it. The pictures are from the extension itself, on real IREE
dumps and the extension's test files.

## Contents

1. [Open a dump](#1-open-a-dump)
2. [Pass list and diffs](#2-pass-list-and-diffs)
3. [Concepts](#3-concepts): what the focus, roles, levels and the other states mean, in
   both the navigation view and the graph
4. [Navigation view](#4-navigation-view)
5. [Graph view](#5-graph-view)
6. [Step through passes](#6-step-through-passes)
7. [Reference](#7-reference): commands, keys, settings, theme colours and limits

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

_Show Dump Flags_ (Command Palette, or the _Dump flags to use_ link in the empty pass list) opens this list with ready-made commands for `iree-compile` and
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

You don't need to open a dump to look at a value: in any MLIR editor, right-click it →
_MLIR Pass Lens_ → _Navigate Value_ or _Open in Graph_, or click _Navigation View_ or
_View as Graph_ in the title bar. In a dump, they open on the pass the cursor is in
([Opening a view](#opening-a-view)).

![The MLIR Pass Lens view with no dump loaded: the open buttons and the help links](images/guide/01-welcome.png)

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

While a dump loads, a bar moves at the top of the pass list. If the list is empty, a spinner
and `Loading pass dumps…` take the place of the open buttons until the load ends.

| Message                                                                                          | Cause                                                                        |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `No pass dumps found in <path>.`                                                                 | The file holds no dump header and no IR, or the folder holds no tree folder. |
| `Could not read <path>: <error>`                                                                 | The file or folder couldn't be read.                                         |
| `Only files on disk can be opened as dumps.`                                                     | The editor's document isn't a file on disk.                                  |
| `Dumps for different scopes interleave. Run with --mlir-disable-threading for a reliable order.` | The dump was made with threading on. Shown once per dump.                    |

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

Icons are VS Code's own (codicons); the name is given for each. Grey text on a row means it
is shown only because _Show Unchanged Passes_ is on.

| Icon                                                                                                           | Row                                                                                                   | In the picture below                                |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| <img src="images/guide/icons/extensions.png" width="20" alt=""> `extensions`, teal                             | A phase. The colour is [`mlirPassLens.phaseIconForeground`](#theme-colours).                          | `executable-targets`                                |
| <img src="images/guide/icons/layers.png" width="20" alt=""> `layers`, blue                                     | A run: passes on several ops, run between two passes on the op above.                                 | `builtin.module, llvm.func`                         |
| <img src="images/guide/icons/symbol-method.png" width="20" alt=""> `symbol-method` (the theme's method colour) | An op that holds code: its name after the dialect ends in `func` or is `function` or `initializer`.   | `func.func @matmul_dispatch_0_matmul_64x32x128_f32` |
| <img src="images/guide/icons/symbol-class.png" width="20" alt=""> `symbol-class` (the theme's class colour)    | Any other op.                                                                                         | `hal.executable @matmul_dispatch_0`                 |
| <img src="images/guide/icons/circle-small-filled.png" width="20" alt=""> `circle-small-filled`, a dot          | A pass on an op below the top level.                                                                  | `iree-codegen-add-fast-math-flags`                  |
| <img src="images/guide/icons/list-tree.png" width="20" alt=""> `list-tree`                                     | A pass on the top-level op, or with no scope: it saw the whole program.                               | The last `iree-op-pipeline-adaptor`                 |
| <img src="images/guide/icons/file-code.png" width="20" alt=""> `file-code`                                     | The input: IR before the first header.                                                                | Not in the picture                                  |
| <img src="images/guide/icons/package.png" width="20" alt=""> `package`                                         | A container pass. Shown only with _Show Unchanged Passes_ on.                                         | The grey `iree-op-pipeline-adaptor` rows            |
| <img src="images/guide/icons/error.png" width="20" alt=""> `error`, red                                        | A failed pass.                                                                                        | Not in the picture                                  |
| <img src="images/guide/icons/circle-small.png" width="20" alt=""> `circle-small`, a hollow dot, grey text      | An unchanged pass, shown only with _Show Unchanged Passes_ on. On the top level it keeps `list-tree`. | `iree-codegen-expand-strided-metadata`              |
| <img src="images/guide/icons/output.png" width="20" alt=""> `output`                                           | The **Log** row: text in the file that isn't IR.                                                      | **Log**                                             |
| <img src="images/guide/icons/file.png" width="16" alt=""> The file icon theme's file or folder icon            | A dump's header row ([Several dumps](#several-dumps)).                                                | `matmul.timing.mlir`                                |

![The pass list grouped by phase then scope, filtered, with a hollow unchanged pass](images/guide/04-pass-list.png)

### Rows

- A pass is labelled by its argument (`cse`), or by its class name when the header has no
  argument. Beside it is its scope (`util.func @mlp`), left out when the pass ran on the
  top-level op or when the group it is in is that scope.
- A group's description counts what is in it: `3 ops · 42 passes · 17 hidden`. The op count
  is there only on a run, and the hidden count only when unchanged passes are hidden.
- A run is labelled by the kinds of op it covers, in the order they first ran:
  `util.initializer, util.func`.
- When a dump holds several runs of the pipeline, phase groups are labelled
  `Run 2 › flow`.
- A line above the passes names the phase profile in use (`IREE profile`), the filter
  (`filter: dispatch`) and how many unchanged passes are hidden (`120 unchanged hidden`).

### Tooltips

Hover a pass for:

| Line                                                  | Shown                                               |
| ----------------------------------------------------- | --------------------------------------------------- |
| The class name, in bold                               | Always                                              |
| `Pass 12 of 340`                                      | For every pass but the input                        |
| `Options: {…}`                                        | When the header has options                         |
| `Scope: util.func @mlp`                               | Always; `top level` when it has none                |
| `File: <path>`                                        | Always                                              |
| `Number path: 102_137`                                | In a tree folder                                    |
| `Phase: flow (…)`                                     | When a phase profile applies; see the reasons below |
| `Container: repeats the changes of its nested passes` | For a container                                     |
| `Unchanged`                                           | For an unchanged pass                               |
| `Failed`                                              | For a failed pass                                   |

The reason after the phase is one of:

- ``rule `^iree-stream-` ``: a rule matched the pass and set its phase;
- `inherited`: no rule moved the phase, so the pass is in the phase of the passes before it;
- ``inherited; rule `^iree-stream-` matched stream, but look-ahead held it back``: a rule for a later
  phase matched, but the passes after it still belong to an earlier one (see `lookAhead`
  under [Settings](#settings)).

![A pass tooltip with its phase and the reason for it](images/guide/05-pass-tooltip.png)

A group's tooltip says what it is (`Phase flow`, `Passes on util.func @mlp`, or
`Passes on 3 ops (util.initializer, util.func), run between two passes on the op above`)
and how many passes it holds.

### Grouping

_Group By…_, in the `…` menu, sets how the list is grouped. It writes
[`mlirPassLens.passListGrouping`](#settings).

| Choice                 | List                                                                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flat                   | Every pass in the order it ran.                                                                                                                                                              |
| By scope, in run order | Passes in the order they ran. Passes on nested ops that ran between two passes of the outer op are grouped by op, under a run when there are several ops. A nested pipeline reads as it ran. |
| By phase               | A group per phase, passes in order inside.                                                                                                                                                   |
| By phase, then scope   | Phase groups, each grouped by scope inside.                                                                                                                                                  |

![The Group By picker](images/guide/07-group-by.png)

The phase choices are offered only when a phase profile applies to an open dump. A dump with
no profile is listed flat under a phase choice. The setting's default, `auto`, is _By
phase, then scope_ when a profile applies, and _By scope, in run order_ otherwise.

### Phases

A phase profile splits a dump into the phases of a compiler pipeline. The built-in profile
is for IREE: it applies when a pass argument starts with `iree-`, and has these phases, in
order:

`input` · `abi` · `preprocessing` · `global-optimization` · `dispatch-creation` · `flow` ·
`stream` · `executable-sources` · `executable-configurations` · `executable-targets` ·
`hal` · `vm`

Rules match pass arguments and only name passes that belong to one phase. A pass that no
rule matches, such as `canonicalize` or `iree-util-*`, stays in the phase of the passes
before it. Passes before the first match are in a phase called `start`. Phases only move
forward, except that a dump of several compiles starts a new run when it goes back to the
start of the pipeline: its groups then read `Run 2 › input` and so on.

Add profiles for other pipelines, or replace the IREE one, with
[`mlirPassLens.phaseProfiles`](#settings). The list regroups as soon as the setting changes.

### Unchanged passes and containers

A pass is unchanged when its IR is the same as the IR it started from:

| The dump has          | Unchanged when                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A Before and an After | the After equals the Before.                                                                                                  |
| Only an After         | it equals the previous After on the same op.                                                                                  |
| Only a Before         | the dump has After dumps for other passes: with `--mlir-print-ir-after-change`, a pass that printed no After changed nothing. |

Locations (`loc(...)` and `#loc` lines) and trailing whitespace don't count as changes.

A container is a pass that runs other passes, such as IREE's `iree-op-pipeline-adaptor`:
its dump only repeats what its nested passes changed. In a tree folder a pass is a container
when other files' numbers start with its number. In a single file, the phase profile names
container passes (`containerPasses`), and one counts only when its nested passes were dumped
too.

Unchanged passes and containers are hidden. _Show Unchanged Passes_ (the eye in the title
bar) shows them, drawn as the [legend](#legend-pass-list-icons) shows;
_Hide Unchanged Passes_ hides them again. Both write
[`mlirPassLens.showUnchangedPasses`](#settings).

### Filter

_Filter_ (the search icon in the title bar) opens a box; the list follows as you type. Terms
separated by spaces must all match, ignoring case, somewhere in a pass's argument, class
name or scope: `flow dispatch` finds `iree-flow-outline-dispatch-regions`. Passes that
don't match are left out, and every group opens so the matches show. _Clear Filter_ (title
bar) brings back the groups as you had them. Opening a dump when none is open, or closing
the last one, clears the filter.

### Open a pass

Click a pass to open its After, or its Before when it has no After, as a
[dump document](#dump-documents). Its right-click menu also has _Open After_ and, for a pass
with both, _Open Before_.

### Diffs

All diffs open in VS Code's diff editor, the earlier IR on the left.

| Command                                            | Where                                                    | Compares                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| _Diff with Previous_                               | Button on every pass, right-click                        | The pass's IR with the previous After on the same op.                                             |
| _Diff Before / After_                              | Button on a pass with a Before and an After, right-click | The pass's Before with its After.                                                                 |
| _Compare Selected_                                 | Right-click, with two passes selected                    | The two passes. **Ctrl+click** (**Cmd+click** on macOS) or **Shift+click** selects a second pass. |
| _Select for Compare_, then _Compare with Selected_ | Right-click                                              | Any two passes, also from two open dumps.                                                         |

_Diff with Previous_ looks for the last After on the same op. When there is none, as for the
first pass on a function in a single file, it takes the last After of an op that encloses
it, such as the module, and cuts the op out of it. When there is nothing earlier, it says
`No earlier dump of <scope> to compare with.` When the enclosing op doesn't hold it, the
message goes on `: <pass> doesn't contain it.`

_Select for Compare_ marks a pass; _Compare with Selected_ then appears on every pass and
compares it with the marked one. The mark is forgotten when its dump is closed or reloaded.

The diff's title names both sides:

| Title                                      | From                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `canonicalize ↔ cse (util.func @mlp)`      | _Diff with Previous_ and comparing two passes; the scope when both share it |
| `cse Before ↔ After (util.func @mlp)`      | _Diff Before / After_                                                       |
| `o2/ir: cse ↔ o3/ir: cse (util.func @mlp)` | Comparing passes of two dumps: each side names its dump                     |

![Diff with Previous: the matmuls move into dispatch regions](images/diff.png)

_Strip Locations_ in the diff's title bar removes every `loc(...)` and `#loc` line from both
sides, so renumbered locations don't show as changes; _Show Locations_ puts them back. The
button shows only when a side has locations. It writes
[`mlirPassLens.diff.stripLocations`](#settings), which is on by default and applies to
every diff the extension opens.

### Title bar

| Button or menu item                                             | Shown                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------- |
| _Filter_                                                        | With a dump open                                         |
| _Clear Filter_                                                  | While filtering                                          |
| _Show Unchanged Passes_ / _Hide Unchanged Passes_               | With a dump open                                         |
| _Reload_, _Close Dump_                                          | With one dump open; with several they are on each header |
| `…` _Open Dump File…_, _Open Dump Folder…_, _Open Recent Dump…_ | With a dump open                                         |
| `…` _Group By…_, _Collapse All_                                 | With a dump open                                         |

## 3. Concepts

### Focus

The navigation view ([section 4](#4-navigation-view)) and the graph
([section 5](#5-graph-view)) show the same state: what one does, the other shows. This
section explains the ideas both share. Sections 4 and 5 say how each view draws them.

The focus is the value or op a view is about. It is the value under the cursor when the
view opens, or the op on the cursor's line: its first result, or the op itself if it has
none. Every other op is marked by how it stands to the focus: a producer, a consumer, both,
or neither ([roles](#legend-roles-and-colours)), and how many steps away it is
([levels](#legend-levels)).

A new view shows the focus with its direct producers and consumers, one step each way.
Roles and levels are worked out on the whole dump: an op the view reaches another way
still gets its role and its full distance from the focus.

A view can also have no focus. It then shows the whole IR with nothing marked, as the
_Navigation View_ button opens it ([Opening a view](#opening-a-view)), and as a view looks
after [_Unfocus_](#reset-unfocus-and-new-views).

### Legend: roles and colours

Each op and block argument a view shows has one role. The badge and the colour go
together:

| Badge | Role     | Meaning                                                                                                                                              | Dark      | Light     |
| ----- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------- |
| ◆     | Focus    | The value or op the view is about.                                                                                                                   | `#3fb950` | `#1a7f37` |
| ▲     | Producer | The focus depends on it, directly or through other ops. A loop's `scf.yield` that carries a value into a producer argument counts as one.            | `#3794ff` | `#0066bf` |
| ▼     | Consumer | It depends on the focus, directly or through other ops.                                                                                              | `#ff8c00` | `#b35c00` |
| ↻     | Loop     | Both a producer and a consumer: a loop carries the data round from the focus back to it.                                                             | `#a970ff` | `#7a3dd1` |
| ◇     | Related  | Shown, but neither a producer nor a consumer of the focus (for example the other users of a producer, or an op an earlier focus showed).             | `#a0a0a0` | `#6a6a6a` |
| ●     | Probed   | The node a [probe](#probe) is about, in the focus's colours.                                                                                         | `#3fb950` | `#1a7f37` |
| none  | Plain    | Shown because its region is [open](#regions), but off the data's path through it.                                                                    |           |           |
| grey  | Dull     | Any badge drawn grey: the node is outside what the colours are about now (a [probe](#probe), a [trace](#trace-to-focus) or a [co-focus](#co-focus)). |           |           |

The hex values are the badge colours. Line backgrounds and graph nodes use the same hues,
more transparent. The focus colours are the theme colours `mlirPassLens.focusForeground`
and `mlirPassLens.focusBackground`, and the related colours `mlirPassLens.relatedForeground`
and `mlirPassLens.relatedBackground`: change them as shown in
[Theme colours](#theme-colours).
The producer, consumer and loop colours are fixed, as they change with the level.

![The roles' badges and colours in a dark and a light theme](images/guide/08-roles.png)

### Legend: levels

Producers, consumers and loop ops carry a level after their badge: how many data-flow
steps they are from the focus, by the shortest way.

| Sample     | Meaning                                                                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `▲1`, `▼1` | A direct producer or consumer of the focus.                                                                                                                                              |
| `▲2`       | A producer two steps before the focus.                                                                                                                                                   |
| `▼1.2.1`   | Inside an [opened region](#regions): the region's op is a consumer at level 1, this op is two steps along the data's path through that region, then one step into a region opened in it. |
| `▲0.1`     | Inside the focus's own opened region, numbered like producers from level 0.                                                                                                              |
| `↻1`       | A loop op. The number is the nearer of its producer and consumer levels; its hover gives both.                                                                                           |
| `▲`, `▼`   | No number: a direct producer or consumer of the [probed](#probe) node.                                                                                                                   |

The colour shows the level too. It is vivid at level 1 and duller at each level up to
level 5; level 5 and beyond look the same. The badge goes from fully opaque to about 36%,
the line background from about 28% to 5% in dark themes (33% to 7% in light ones). Steps
into a region are a little duller than the region's op: a quarter of a level for each
step, up to three, so never as dull as the next level.

The focus, a probed node and related ops have no level.

![The same op as a level-1 producer and as a level-4 producer, to show the shading](images/guide/09-levels.png)

### Legend: expanded and chain-end badges

A producer's or consumer's badge also says whether there is more to see its way.

| Badge                                | Meaning                                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| ▲2, ▼2 (solid)                       | That way is not expanded yet: the op's own producers (▲) or consumers (▼) are not shown from it.         |
| △2, ▽2 (hollow)                      | That way is expanded: the op's producers (△) or consumers (▽) are shown.                                 |
| △ with a bar across the tip (top)    | A chain's end: the op has no producers anywhere in the dump.                                             |
| ▽ with a bar across the tip (bottom) | A chain's end: the op has no consumers anywhere in the dump.                                             |
| ↻1                                   | A loop op has no hollow form. A click on it expands both ways, or collapses both when both are expanded. |

A chain's end looks hollow whether or not it was expanded: there is nothing to expand.
Block arguments get the chain-end form too (a function argument is a producer with no
producers).

![Close up of solid, hollow and chain-end badges](images/guide/11-badges.png)

### Expand and collapse

A new view starts with the focus expanded one step each way. From there it grows and
shrinks one op at a time:

- _Expand Producers_ shows where the op's operands come from: the ops that define them,
  the values it captures into its regions, and with [memory flow](#memory-flow) the ops
  that last modified the memrefs it uses.
- _Expand Consumers_ shows the users of the result under the cursor, or of all the op's
  results elsewhere on its line; for an op inside a region, the op its values leave to;
  and the next users of memrefs it modifies.
- _Expand This Operand_, with the cursor on one operand, shows only that operand's
  producer. _Collapse This Operand_ takes it away again.
- _Collapse Producers_ and _Collapse Consumers_ take that expansion away, with everything
  only it showed, also what an earlier focus had shown through it.

Expanding shows a [hidden](#hide-and-unhide) op again if the expansion reaches it.

You can expand and collapse from the keyboard, the right-click menu, a result's hover, a
click on the badge ([badges](#legend-expanded-and-chain-end-badges)), or the graph's arrows
on a node. A menu or hover entry is offered only when it would change the view.

On the focus, _Levels_ sets how far each way goes: `▲ Levels: 1 · 3 · 5 · All · Custom…`
for producers and the same with ▼ for consumers, each only when the focus has some.

- A number shows exactly the producers (or consumers) up to that many steps away. Farther
  ones go. So do ops that are neither producers nor consumers, shown by an expansion or an
  earlier focus, and a trace that reaches farther. The other way stays as it is.
- _All_ expands that way until nothing new is reached, and takes nothing away.
- _Custom…_ asks _How many levels deep_ and takes a whole number, 1 or more.

### Regions

Walks never go into a region on their own, but they come out of one: from a
`linalg.generic` body's `linalg.yield` to the `linalg.generic`'s result, for example. A
value bound to a region argument (`outs(%5)` to `%out`) counts as used by the region's op.

- _Open Region_ shows the block arguments and ops directly in an op's regions. Region ops
  inside it stay closed. A region op's hover offers it as `Open region (N ops)`, counting
  the ops directly in its regions. It applies to a shown op that has a body.
- _Close Region_ takes the body away again, also what an earlier focus or a trace inside it
  kept shown; what they showed outside the region stays. A trace with ops inside goes. On
  a region around the focus, only the rest of the body goes.
- In the graph, _Expand Sub-Regions_ and _Collapse Sub-Regions_ open or close the regions
  directly inside an op and leave those nested deeper as they are; _Expand All
  Sub-Regions_ and _Collapse All Sub-Regions_ go to any depth. On empty space outside every
  box, _Expand Regions_, _Collapse Regions_ and their _All_ forms do the same for the
  outermost ops of the graph.

In an opened region the ops on the data's path are numbered on from the region's op
([levels](#legend-levels)). For a consumer, the path starts where the data from the focus
comes in: the arguments bound to it, and the ops that use it captured. For a producer, it
goes back from where the result leaves, the terminator. A loop op's region is on both
paths. The other ops in the region are plain: shown, with no mark. An op there that you
reach by expanding is related instead.

The whole graph (_Show Whole Graph_ in the graph) adds the rest of the IR around the
focus. It opens only the regions that were open already and those around what was shown;
with nothing open at the top it opens the functions, but nothing in them. A view stays
whole when you focus another op. A view that has never had a focus opens its graph whole.
See [section 5](#5-graph-view).

A value defined outside a region op and used inside its body is captured. When the view
shows both the value and the region op, the line of the use shows too, marked `↳`
([line decorations](#legend-line-decorations)).

![An opened dispatch region in the navigation view, its body numbered ▲0.1 and on from the region's result](images/open-region.png)

### Probe

A probe answers "what feeds this op, and what uses it?" without moving the focus. Probe a
node (**Space**, the hover's _Probe_ link, _Probe / Clear Probe_ in the right-click menu,
or a double-click in the graph) and the colours are about it until you clear it:

- the probed node gets the probe badge, or keeps its own if it is the focus
  ([roles](#legend-roles-and-colours));
- its direct producers and consumers get their badges with no level
  ([levels](#legend-levels));
- everything else is dull ([roles](#legend-roles-and-colours));
- the focus keeps an outline, so you can still find it
  ([line decorations](#legend-line-decorations), [node marks](#legend-node-marks)).

The navigation view also marks direct producers and consumers it doesn't show, on lines
that are on screen while all IR shows.

Probing the focus shows only its direct producers and consumers. Probe it again to see
all levels again. Probing the probed node again (or _Clear Probe_) brings the focus's
colours back.

A probe only changes colours: it is no undo step and is not kept over a window reload.
It clears by itself when the focus changes, when a trace is made, or when the probed node
leaves the view.

![A probe in the navigation view: the probed op ●, its neighbours ▲ and ▼, grey badges elsewhere, and the outlined focus](images/guide/13-probe.png)

### Trace to Focus

_Trace to Focus_ shows how a value is connected to the focus. Run it from the right-click
menu, the hover's _Trace_ link or the graph's node menu, on any op or value but the focus.

When data flows between the value and the focus, either way, the trace holds every op on
every path between them. When it doesn't, a picker titled _Trace to Focus_ offers the
questions that have an answer:

| Choice          | What it finds                                                | Breadcrumb                          |
| --------------- | ------------------------------------------------------------ | ----------------------------------- |
| _Common source_ | The nearest op that both the focus and this value depend on  | `%focus ◀ … ◀ %source ▶ … ▶ %value` |
| _Meeting point_ | The nearest op that depends on both the focus and this value | `%focus ▶ … ▶ %join ◀ … ◀ %value`   |

With neither, the message is _No connection to the focus._

Hover a traced op's result for the breadcrumb, `Trace: %a ◀ %b ▶ %c`: one shortest chain
from the focus to the value, where ◀ steps to a producer and ▶ to a consumer. Each step
links to its line. A trace with more ops than the chain adds `(+N more ops on other
paths)`. Below it:

- _Next Connection_ moves a common-source or meeting-point trace to the next nearest
  candidate, and wraps round after the last. It shows only when there is more than one.
- _Clear Trace_ ends the trace. It is also in the view's title bar, the right-click menu
  and the graph's menu on a traced node.

`mlirPassLens.trace.skipTrivialSources` ([settings](#settings), on by default) leaves out
constants (ops with no operands) and function arguments as common sources, as nearly
everything shares them.

While there is a trace, its ops keep their colours and everything else is dull and faded
([line decorations](#legend-line-decorations), [graph nodes](#legend-node-marks)). The
traced ops are shown, unless you hide one. A trace ends when the focus changes, with
_Show Only Focus_, _Reset View_ and _Unfocus_, and when a _Levels_ choice, _Show Only
Producers and Consumers_ or a closed region takes one of its ops away.

![A trace in the navigation view: the breadcrumb hover, faded lines off the trace, and teal marks in the scrollbar](images/guide/14-trace.png)

### Hide and unhide

_Hide_ (right-click, the hover's _Hide_ link, or the graph's node menu) takes an op or
argument out of the view, with what the view showed only through it. A hidden node stops
walks: nothing beyond it shows through it. In a view without a focus, only the node and
what is inside it go.

- The focus can't be hidden, so _Hide_ isn't offered on it. A node that becomes the focus
  is unhidden.
- Hiding a pinned node unpins it.
- An expansion that reaches a hidden node shows it again, and so does _Go to Definition_
  on a use of it.
- _Unhide_ brings a node back as it was before, with what was reached only through it.
  _Unhide All_ (right-click, the status bar's action picker, or the graph's empty-space
  menu) brings them all back.

_Show Hidden Nodes_ (right-click, the status bar's action picker, or the eye in the
graph's title bar) draws the hidden nodes the view would otherwise show, faded, where they
are ([line decorations](#legend-line-decorations), [node marks](#legend-node-marks)); not
what lies beyond them. Hover one in the view for `Hidden · Unhide`, or right-click it for
_Unhide_; in the graph its menu has only _Unhide_. _Hide Hidden Nodes_ puts them away
again. Showing hidden nodes applies to the view and its graph together, changes no
state (so it is no undo step), and is off again after a window reload.

![Show Hidden Nodes in the navigation view: hidden lines faded, with the Unhide hover](images/guide/17-hidden-nodes.png)

### Pin

_Pin_ is in the graph's node menu. A pinned node stays shown whatever else changes: a new
focus, a _Levels_ choice, closed regions, collapsed expansions, _Show Only Focus_. It keeps
only itself: what it was expanded to, and its open region, go when the change would have
taken it away without the pin. Only a shown node can be pinned, and a hidden node can't
stay pinned.

_Unpin_ (on a pinned node) lets it go, unless something else still shows it. _Unpin All_
(the graph's empty-space menu) unpins every node, and _Reset View_ does too. Marked nodes
can be pinned or unpinned in one step ([section 5](#5-graph-view)). The graph draws a pin
mark ([node marks](#legend-node-marks)); the navigation view shows a pinned node like any
other, and its hover's `Reached:` path says `⋯ pinned ⋯`. Pins are kept over a window
reload.

### Tags

A tag is your own note on a node. _Add Tag…_ in the graph's node menu asks for a tag, or
several separated by commas; _Edit Tags…_ (on a tagged node) shows them all to change.

- Each tag is trimmed. Empty tags, and tags the node already has, are dropped.
- _Add Tag…_ keeps the node's tags and adds the new ones after them. It needs at least one
  tag (_Enter a tag_).
- _Edit Tags…_ with an empty value removes all the node's tags.

Tags change nothing that is shown. They stay on a node while it is out of view, are kept
over a window reload, and undo takes a change back. The graph draws them under the node's
label ([node marks](#legend-node-marks)); the navigation view doesn't show them.

### Memory flow

After bufferization, data also flows through memref buffers, where no SSA value connects
the op that writes a buffer to the op that reads it. With memory flow on, an op that
modifies a memref is the producer of the memref's later users, until another op modifies
it. Walks, expansions, traces and roles all follow it.

- Views, loop arguments and bindings that name the same buffer count as one memref.
- A loop or an `scf.if` modifies what the ops in it modify.
- Some of it is assumed, as the text doesn't say: a call, or an unknown op without
  results, modifies every memref it is given, and two function arguments are never the
  same buffer.
- In an `scf.for` or `scf.while`, a memref modified later in the body is what the next
  iteration reads. The hover says `in the iteration before`.

When the op that last modified a memref used another name for it (a subview's, say), the
navigation view says so at the end of the using op's line, `← %m as %s at line N`
([inline text](#legend-inline-text)), and the graph draws a memory line
([lines](#legend-lines)). A memref operand's hover names the ops that last modified it
([Hovers](#hovers)).

`mlirPassLens.navigation.memoryFlow` ([settings](#settings), on by default) turns it off.
A change applies to navigation views opened after it.

### Co-focus

A pass can turn one op into several at the same location, as when it rewrites a
`linalg.matmul` into a few `linalg.generic`s. When you [step](#6-step-through-passes) to
that pass, the view follows all of them: they become the co-focus.

- The focus is the op that stands for the original: the last one whose result, or whose
  write to memory, is used outside the co-focus. A `yield` or `return` among them is not
  chosen.
- An op nested in another op's region counts as part of that op.
- Ops the pass left alone at the location are left out: kinds of op (the same name and
  location) that are there as many times after the pass as before, such as the padding of
  a convolution. The status bar then says how many of the ops at the location are in the
  co-focus: `2 of 4 ops at this location`.
- Every op outside the co-focus turns dull. [Probe](#probe) one to see its own producers
  and consumers.
- The co-focus stays while the focus is one of its ops: _Focus Here_ on another of them
  keeps it, and _Reset View_ keeps it. Focusing an op outside it, _Unfocus_, _Show Only
  Focus_ and _Show Only This Node_ end it, and closing a region drops the ops in it.

It works the other way round too. When a pass makes one op of several and gives it all
their locations, `loc(fused["a.mlir":4:8, "a.mlir":5:8])`, stepping back from that op
finds every op it was made of, and they become the co-focus. A pass that keeps only one
of the locations leaves nothing to find the others by.

The navigation view marks the co-focus with a bar beside the badges
([line decorations](#legend-line-decorations)) and in the scrollbar
([scrollbar lanes](#legend-scrollbar-lanes)); the graph with an outline
([node marks](#legend-node-marks)). The colour is the theme colour
`mlirPassLens.groupMark` ([theme colours](#theme-colours)).

### Undo and redo

Each navigation view has its own undo history, and its graph shares it: **Ctrl+Z** and
**Ctrl+Y** (or **Ctrl+Shift+Z**) work in either; on macOS **Cmd+Z** and **Cmd+Shift+Z**.
_Undo_ and _Redo_ are also in the view's title-bar overflow menu, its right-click menu and
the status bar's action picker.

Every change to what a view shows or marks is one undo step: expanding, collapsing,
_Levels_, focusing, hiding and unhiding, pins, tags, opening and closing regions, a trace,
narrowing, _Unfocus_ and _Reset View_. Several marked nodes hidden or pinned at once are
one step. A step that changes nothing makes none. Undo puts the cursor back on the op the
change was about, if it is still shown, else on the focus.

These change only what is drawn and are no undo steps: a [probe](#probe), _Show Hidden
Nodes_, _Collapse IR_ and _Show All IR_, _Hide Locations_ and _Show Locations_. The history
is not kept over a window reload.

### Reset, unfocus and new views

| Action             | Where                                                                                   | What it does                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Focus Here_       | **Enter**, right-click, the hover's _Focus_ link, graph menu, middle-click in the graph | Makes the value under the cursor the focus (on an op's name, its first result, or the op if it has none), expanded one step each way. On an op the view shows, the view keeps everything it showed. A whole graph stays whole. Elsewhere only the expansions still reached stay. The trace ends; the co-focus stays if the new focus is in it. |
| _Unfocus_          | right-click (with a focus), the status bar's action picker, graph menu                  | Drops the focus, its trace and co-focus. The view keeps showing what it did, with nothing marked.                                                                                                                                                                                                                                              |
| _Reset View_       | title bar, right-click, the status bar's action picker                                  | Back to the focus with one step each way: expansions, the trace, hidden ops, open regions, the whole graph and pins all go. The focus, its co-focus and tags stay. Without a focus it only resets a whole graph, to the overview.                                                                                                              |
| _Show Only Focus_  | graph empty-space menu (with a focus), the graph's size guard                           | Leaves the focus and pinned ops. Expansions, the trace, open regions, the whole graph and the co-focus go. The focus's arrows bring its neighbours back.                                                                                                                                                                                       |
| _Open in New View_ | **Alt+Enter**, right-click                                                              | Opens another navigation view of the same dump, focused on the value under the cursor, with its own state and history.                                                                                                                                                                                                                         |

### Narrowing a graph

These two are in the graph only. Each is one undo step, and the navigation view follows.

_Show Only Producers and Consumers_ (the filter button in the graph's title bar, or its
empty-space menu) needs a focus. It keeps the focus, the producers, consumers and loop
ops shown now, the co-focus and pinned ops. Related and plain ops go, and the whole graph
is whole no more. Use it to narrow a graph that opened whole down to what matters for the
focus.

- What is kept hangs from the focus as if you had expanded it from there, so the badges
  and arrows work as usual. Your own expansions that show only kept ops stay.
- A region stays open only if it holds kept ops that only the open region shows (ops on
  the data's path through it). Such a region still shows its whole body, a loop's
  induction variables too. Other kept ops show in their enclosing op's box.
- A trace stays only if all its ops are kept.
- When the graph isn't whole and nothing would go, it does nothing.

_Show Only This Node_ (a node's menu) makes the node the focus and keeps only it and the
pinned ops: _Focus Here_ and _Show Only Focus_ in one step. On the focus it is _Show Only
Focus_.

## 4. Navigation view

### Legend: line decorations

A navigation view is a read-only editor tab holding the whole dump, with the ops the view
shows marked and the rest folded away or dimmed. What its marks mean is in
[section 3](#3-concepts); this section says how the view draws them and how to use it.

![A navigation view: the focus, producers and consumers at two levels, a loop op, related lines, a region bar, a captured use, a closed gap and the scrollbar marks](images/guide/10-navigation-view.png)

| Sample                                 | Meaning                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coloured line background               | The line shows an op or argument with a role, in the role's colour ([roles](#legend-roles-and-colours)) shaded by [level](#legend-levels). Plain and dull ops have none.                                                                                                                       |
| Badge column                           | One slot before every line, as wide as the widest badge, so the badges and the IR after them line up. An op's badge is on its first line, bold, in its role's colour ([roles](#legend-roles-and-colours), [badges](#legend-expanded-and-chain-end-badges)).                                    |
| Pointer on a badge                     | The badge is clickable: a click expands that way, or collapses it when it is expanded. A loop op's badge works both ways. A chain's end, an argument's badge, and a node the view doesn't show can't be clicked.                                                                               |
| Badge on an argument line              | A line that declares block arguments carries the badge of its argument nearest the focus. When the line is the first line of a shown op (`func.func @f(%a: f32)`, `scf.for … iter_args(%acc = %init)`), it carries the op's badge instead, and the arguments' badges are in the argument tips. |
| ●                                      | The [probed](#probe) node.                                                                                                                                                                                                                                                                     |
| Grey badge, no background              | A dull node: outside what the colours are about (a probe, a trace or a co-focus).                                                                                                                                                                                                              |
| 1px green outline                      | The focus, while another node is probed.                                                                                                                                                                                                                                                       |
| Grey `▲1 %arg` before arguments        | Argument tips: each marked block argument's badge and name, in source order, after the symbol they belong to (`@f` in `func.func @f(...)`) or at the start of a block label.                                                                                                                   |
| 2px bar on the left                    | Region bar: the body lines of a shown region op, in that op's colour (the innermost op's, when they nest); grey when the op is dull.                                                                                                                                                           |
| `↳` and an underlined name             | A captured use ([regions](#regions)): `↳` in the indentation, in the colour of the region op that captures the value, and the value's name underlined.                                                                                                                                         |
| 2px white or black bar after the badge | The [co-focus](#co-focus): on every line of each of its ops, their regions included.                                                                                                                                                                                                           |
| Text at 55% opacity                    | Context lines: the headers, block labels and closing braces of the ops around what is shown. Only while the view has a focus and no trace.                                                                                                                                                     |
| Text at 45% opacity                    | Lines off a [trace](#trace-to-focus) while there is one; otherwise the hidden nodes _Show Hidden Nodes_ draws ([hide](#hide-and-unhide)).                                                                                                                                                      |
| Brief white or black flash             | The lines an expansion just brought into view or reached. It holds for a quarter of a second, then fades over half a second.                                                                                                                                                                   |

### Legend: inline text

| Sample                  | Meaning                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `%in: f32 ← %3`         | An inlay hint after a region argument that stands for an `ins(…)` operand: here `%3`. **Ctrl+click** it (**Cmd+click** on macOS) to go to `%3`, which shows it if it is hidden. Arguments whose binding is written out in the text (`iter_args(%acc = %init)`) get none.                                                                             |
| `%out: f32 ← %4 (out)`  | The same for an `outs(…)` operand.                                                                                                                                                                                                                                                                                                                   |
| `← %m as %s at line 12` | At the end of an op's line, in tan: the op uses memref `%m`, which the op at line 12 last modified under another name, `%s` ([memory flow](#memory-flow)). Up to three are named, then `and N more`. A change in a loop's iteration before gets none. The colour is the theme colour `mlirPassLens.modifiedLabel` ([theme colours](#theme-colours)). |
| `⋯ 42 lines`            | After a line that has a folded gap under it: how many lines the gap holds ([gaps](#gaps-and-locations)).                                                                                                                                                                                                                                             |

![A memory label at the end of a line, and argument inlay hints](images/guide/15-memory-label.png)

### Legend: scrollbar lanes

The scrollbar shows where the marked ops are in the dump.

| Lane   | Mark                                                                                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Centre | The focus, producers, consumers and loop ops, in their role colours ([roles](#legend-roles-and-colours)). Related ops have none. While a node is probed, the focus is marked green too. |
| Left   | The ops of a [trace](#trace-to-focus), teal: the theme colour `mlirPassLens.traceOutline` ([theme colours](#theme-colours)).                                                            |
| Right  | The ops of the [co-focus](#co-focus), white or black: the theme colour `mlirPassLens.groupMark`.                                                                                        |

### Opening a view

Open a navigation view from any MLIR editor (a `.mlir` file, a dump opened from the pass
list, or another editor in the MLIR language):

- _Navigate Value_ (**Ctrl+Alt+N**, **Cmd+Alt+N** on macOS, or right-click → MLIR Pass
  Lens → _Navigate Value_) opens a view focused on the value under the cursor, else the op
  on the cursor's line ([focus](#focus)). It opens in a new tab, in the same editor group,
  or beside it with `mlirPassLens.navigation.openBeside` on ([settings](#settings)).
- _Navigation View_ in the editor title bar opens a view of the dump at the cursor with no
  focus. It takes the raw editor's place (unless that has unsaved changes), with the cursor
  where it was.
- _Open in Graph_ (right-click → MLIR Pass Lens → _Open in Graph_) opens a view focused at
  the cursor and its graph together;
  _View as Graph_ in the title bar opens a view with no focus and its graph
  ([section 5](#5-graph-view)).
- In a view, _Open in New View_ (**Alt+Enter**) opens another view on the value under the
  cursor ([new views](#reset-unfocus-and-new-views)).

A view with a focus starts with the focus's direct producers and consumers shown, one step
each way ([focus](#focus)). In a dump file, each of these opens on the pass the cursor
is in: the view holds only that dump, from its header to the next. A view opens with all IR shown:
_Collapse IR_ folds what it doesn't show ([gaps](#gaps-and-locations)).

The tab is named after the focus and the pass:
`%17 · iree-dispatch-creation-form-dispatch-regions.mlir`, or `Navigation · …` without a
focus. The pass is the dump's pass argument, or the file name for a plain file. The
document's first line is `// Navigation view`, then the whole dump. It is read-only; only
the folds and decorations change.

Open views come back after a window reload with their state: focus, expansions, hidden,
pinned and tagged ops, open regions, the trace, and whether the IR was collapsed. A probe,
_Show Hidden Nodes_ and the undo history don't. A view whose dump is no longer loaded
shows `// This navigation view is closed, or its dump is no longer loaded.`

A view on a file you edit follows the edits and keeps its state. If an edit removes the
focus, the view keeps its last good state, stops following the file and says so
([messages](#navigation-view-messages)).

### Gaps and locations

With _Collapse IR_ (title bar, right-click, or the status bar's action picker), every run
of lines the view doesn't show folds under the line above it, which ends in `⋯ N lines`
([inline text](#legend-inline-text)). A run at the top of the dump folds under the first
line, `// Navigation view`. A shown region op whose body hides something and shows nothing
else folds its whole body as one gap. Unfold a gap by hand to read it: it stays open until
the next _Collapse IR_. _Show All IR_ unfolds every gap. In the title bar, _Collapse IR_
shows only while the view has a focus.

_Hide Locations_ (title bar or right-click, when the dump has locations) hides every
`loc(...)`, which then takes no width, and folds the `#loc` alias lines. Only the display
changes: copy and search still see the text, and passes are still matched by location. An
op's hover then shows its location ([hovers](#hovers)). It sets
`mlirPassLens.navigation.hideLocations` ([settings](#settings)), so every navigation view
follows it; _Show Locations_ turns it off.

### Hovers

Hover a name in a view for what applies to it. The links act on the hovered node.

| Where you hover                            | What the hover shows                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A result name of a shown op                | `Reached:` how the view reached it from the focus, as a path of steps (below), then the lines below, then the action links.                                                                                                                                                                                                                                                                                  |
| … on a loop op                             | `↻ On a loop through the focus: producer at level 2, consumer at level 1`                                                                                                                                                                                                                                                                                                                                    |
| … on an op with memory flow                | `Memory: reads %m written by %x; writes %m read by %y`, up to three of each, then `and N more`.                                                                                                                                                                                                                                                                                                              |
| … with locations hidden                    | `Location: …`, cut at 400 characters.                                                                                                                                                                                                                                                                                                                                                                        |
| … the action links                         | `▲ Expand` or `▲ Collapse`, `▼ Expand` or `▼ Collapse` (whichever applies), `Focus` · `Trace` · `Hide` (`Graph` instead of `Trace` without a focus), `Probe` or `Clear Probe`, and `Open region (N ops)` or `Close region` on a region op. On the focus: the expand links, `Graph`, `Probe`, the region link, then `▲ Levels: 1 · 3 · 5 · All · Custom…` and `▼ Levels: …` ([levels](#expand-and-collapse)). |
| … on a traced op                           | Under a rule: `Trace: %a ◀ %b ▶ %c` with `(+N more ops on other paths)`, then `Next Connection` and `Clear Trace` ([trace](#trace-to-focus)).                                                                                                                                                                                                                                                                |
| An operand (a use)                         | `%x: type`, `Produced by op` (or `a block argument`), with `(hidden)` when the view doesn't show the producer; on a memref `Last modified by op as %s at line N` (`, in the iteration before` for a change a loop's previous iteration made); and `Expand This Operand` when it applies.                                                                                                                     |
| A region argument bound to `ins` or `outs` | `Stands for %3` (`(out)` for `outs`), the operand's type and producer as above, and `Go to Definition`.                                                                                                                                                                                                                                                                                                      |
| A value the view doesn't show              | Its location when locations are hidden, then `Focus` · `Trace` (or `Graph` without a focus) · `Probe`.                                                                                                                                                                                                                                                                                                       |
| A captured use (`↳`)                       | `%v is captured by op` and `Go to owner`, which scrolls to the capturing op.                                                                                                                                                                                                                                                                                                                                 |
| An op's name                               | On a region op the view shows, `Open region (N ops)` or `Close region`; on an op without results, its location when locations are hidden.                                                                                                                                                                                                                                                                    |
| A hidden node drawn by _Show Hidden Nodes_ | `Hidden · Unhide`, and nothing else.                                                                                                                                                                                                                                                                                                                                                                         |

The steps of a `Reached:` path, such as `Reached: %5 ← %4 ← here`, start at the focus:

| Step                | Meaning                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `←`                 | To a producer.                                                                                                   |
| `→`                 | To a consumer.                                                                                                   |
| `⊞`                 | Into the body of an opened region.                                                                               |
| `⋯ not connected ⋯` | Shown from another starting point (an earlier focus, or the whole graph), with no data-flow path from the focus. |
| `⋯ pinned ⋯`        | Shown because it is [pinned](#pin).                                                                              |
| `⋯ same location ⋯` | Shown because it is in the [co-focus](#co-focus).                                                                |
| `⋯ trace ⋯`         | Shown because it is on the [trace](#trace-to-focus).                                                             |

The focus itself has no `Reached:` line. A block argument the view shows without an `ins`
or `outs` binding (a function's arguments, `iter_args`) has no hover: use the right-click
menu on it.

![The hover on a producer's result: the Reached path and the action links](images/guide/12-hover.png)

### Navigation view right-click menu

Right-click in a view and choose MLIR Pass Lens for the actions on the op or value under
the cursor. Each entry shows only when it applies.

| Entry                                                               | Shows                                                                                  |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| _Expand Producers_, _Expand This Operand_, _Expand Consumers_       | When it would show more. _Expand This Operand_ needs the cursor on an operand.         |
| _Open Region_                                                       | On a shown region op with a body that is closed.                                       |
| _Collapse Producers_, _Collapse This Operand_, _Collapse Consumers_ | When there is an expansion to take away.                                               |
| _Close Region_                                                      | On an open region op.                                                                  |
| _Focus Here_                                                        | On any node but the focus.                                                             |
| _Unfocus_                                                           | When the view has a focus.                                                             |
| _Probe / Clear Probe_                                               | On any op or value.                                                                    |
| _Open in Graph_                                                     | On any op or value: focuses it and opens the graph.                                    |
| _Hide_ / _Unhide_                                                   | _Hide_ on any node but the focus; _Unhide_ on a hidden node _Show Hidden Nodes_ draws. |
| _Open in New View_, _Reset View_                                    | Always.                                                                                |
| _Trace to Focus_                                                    | On any node but the focus.                                                             |
| _Next Connection_                                                   | When a common-source or meeting-point trace has another candidate.                     |
| _Clear Trace_                                                       | While there is a trace.                                                                |
| _Collapse IR_ / _Show All IR_                                       | Always, whichever applies.                                                             |
| _Hide Locations_ / _Show Locations_                                 | When the dump has locations.                                                           |
| _Show Hidden Nodes_ / _Hide Hidden Nodes_, _Unhide All_             | When the view has hidden nodes it could show.                                          |
| _Undo_, _Redo_                                                      | Always.                                                                                |
| _Reveal in Source_                                                  | Always: opens the dump or file the view was made from, at the cursor's line.           |

In other MLIR editors the menu has _Navigate Value_ and _Open in Graph_, and _Open as Dump
File_ on a file on disk with dump headers that isn't loaded yet ([section 1](#1-open-a-dump)).

![The MLIR Pass Lens submenu in a navigation view](images/guide/18-context-menu.png)

### Status bar

While a view with a focus is active, the status bar shows `◆` and the focus's op name,
such as `◆ linalg.matmul` (for a block argument, the op that owns its region). Click it for
the _Navigation View_ picker: _Undo_, _Redo_, _Unfocus_, _Reset View_, _Collapse IR_ or
_Show All IR_, _Hide Locations_ or _Show Locations_, _Show Hidden Nodes_ or _Hide Hidden
Nodes_, _Unhide All_, _Clear Trace_ and _Reveal in Source_, each only when it applies.

After a step to another pass the status bar also says how the focus was found for a few
seconds ([section 6](#6-step-through-passes)).

### Navigation view title bar

| Button                              | Does                                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ← _Previous Pass_, → _Next Pass_    | Opens the view on the neighbouring pass ([section 6](#6-step-through-passes)).                                   |
| _View as Graph_                     | Opens the view's graph beside it ([section 5](#5-graph-view)).                                                   |
| _Raw Dump_                          | Puts the dump the view was made from in the view's place, at the same line.                                      |
| _Collapse IR_ / _Show All IR_       | Folds what the view doesn't show, or unfolds it ([gaps](#gaps-and-locations)). _Collapse IR_ needs a focus here. |
| _Hide Locations_ / _Show Locations_ | When the dump has locations ([gaps](#gaps-and-locations)).                                                       |
| _Reset View_                        | [Reset](#reset-unfocus-and-new-views).                                                                           |
| _Clear Trace_                       | While there is a [trace](#trace-to-focus).                                                                       |
| `…` menu                            | _Undo_, _Redo_, _Reveal in Source_.                                                                              |

### Navigation view keys

These work while a navigation view has the keyboard. All keys are listed in
[Keys](#keys).

| Key                                              | Action                                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **Alt+Up** / **Alt+Down**                        | _Expand Producers_ / _Expand Consumers_ of the op at the cursor. **Alt+Up** on an operand expands only that operand. |
| **Alt+Shift+Up** / **Alt+Shift+Down**            | _Collapse Producers_ / _Collapse Consumers_.                                                                         |
| **Enter**                                        | _Focus Here_.                                                                                                        |
| **Space**                                        | _Probe_ the op at the cursor, or clear the probe.                                                                    |
| **Alt+Enter**                                    | _Open in New View_ (not while the find widget is open).                                                              |
| **F12**, **Ctrl+click** (**Cmd+click** on macOS) | Go to the definition in the view. A hidden definition is expanded into view first, as one undo step.                 |
| **Ctrl+Z** (**Cmd+Z**)                           | _Undo_.                                                                                                              |
| **Ctrl+Y**, **Ctrl+Shift+Z** (**Cmd+Shift+Z**)   | _Redo_.                                                                                                              |

### Navigation view messages

| Message                                                                                      | When                                                                                                                                                                |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Put the cursor on an SSA value or an op line first._                                        | _Navigate Value_ with the cursor on no value and no op.                                                                                                             |
| _Put the cursor on an SSA value or an op first._                                             | _Open in Graph_ in a view with the cursor on no value and no op.                                                                                                    |
| _The focus of a navigation view no longer exists in its source._ (_Close_, _Pick new focus_) | An edit to the view's file removed the focus. _Close_ closes the view; _Pick new focus_ opens the file and says _Put the cursor on a value and run Navigate Value._ |
| _No connection to the focus._                                                                | _Trace to Focus_ found no path, common source or meeting point.                                                                                                     |
| _Navigation view update failed: …_                                                           | A change to the view failed; the view keeps working.                                                                                                                |

## 5. Graph view

### Legend: nodes

![A real render with its parts labelled: the focus, a producer, a consumer and loop ops in their role colours, an open scf.for box with its strip, start, step and end and loop variable, a closed region op, a pinned and a tagged node, a carried (dashed) and a capture (dotted) line, and a line name](images/guide/19-graph-legend.png)

The graph draws each op the view shows as a node, producers above and consumers
below. It uses the editor's font.

| Shape                                | What it is                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rounded box                          | An op. The label is its result names and op name, without types: `%0 = arith.addf`, `%5:2 = scf.for`, `func.return`. An op name longer than 24 characters is cut at the front, from a `.` where it can be (`…compute_barrier.start`). An op that wraps another by name shows that name (`%1 = "onnx.Relu"`); `mlirPassLens.graph.quotedNameOps` lists these ops (see [Settings](#settings)). |
| Box with round ends (a pill)         | The loop variable of an open `scf.for`. The lines of the loop's `start`, `step` and `end` join into it at a dot.                                                                                                                                                                                                                                                                             |
| Name in the strip under a box header | A region argument of an open region. It is a node like any other: click, hover and right-click it. See the strip in [Legend: node marks](#legend-node-marks).                                                                                                                                                                                                                                |
| Box around other nodes               | An open region op, with the shown ops of its regions inside. Its header holds its chevron, label and tags.                                                                                                                                                                                                                                                                                   |
| Box with a grey name and no chevron  | A context box: a region op the view doesn't show, drawn because an argument of its region is shown. It says whose argument that is. Nothing can be done with it, a click on it is a click on empty space, and it goes when the argument does. Its tooltip says `Not shown itself: this box says which op the arguments in it belong to`.                                                     |

Each node is filled with its role colour as a translucent tint over an opaque
base, so lines behind it don't show through. The colours and their levels are
those of [Legend: roles and colours](#legend-roles-and-colours) and
[Legend: levels](#legend-levels).

| Fill and border                          | Meaning                                                                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Role tint, 1px border in the role colour | A producer (blue), consumer (orange) or loop op (purple), duller at each level.                                                           |
| Green tint, 2px green border             | The node the colours are about: the focus, or the probed node while one is [probed](#probe).                                              |
| 1px green border                         | The focus while another node is probed, so you can still find it. Its fill is its role towards the probed node.                           |
| Editor background, 1px grey border       | Any other node: [related](#legend-roles-and-colours) and plain ops look the same in the graph. The node tooltip tells a related op apart. |
| Role tint at 35% opacity, 1.5px border   | An open region op's box. Its header has the same tint without a border.                                                                   |

The green is `mlirPassLens.focusForeground` and `mlirPassLens.focusBackground`,
and the grey is the theme's description colour (see
[Theme colours](#theme-colours)).

### Legend: node marks

| Mark                                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ▸ before the label                                | A closed region op. Click the chevron to open the region inside the graph ([Regions](#regions)).                                                                                                                                                                                                                                                                                                                                            |
| ▾ before the label, in a box's header             | An open region op. Click the chevron to close it.                                                                                                                                                                                                                                                                                                                                                                                           |
| Dashed grey outline with an italic name           | A section: one region of an open op with several. It is named by the keyword that opens the region (`do`, `else`, `case 2`, `default`); the first region is `before` in an `scf.while` and `then` in an `scf.if` with an `else`, and has no name otherwise. Sections stand in region order, so `before` is above `do`. The dashes are 4/3 at 60% opacity.                                                                                   |
| Band under a box's or section's header            | The strip naming the region's arguments, each beside the line that brings its value; names without one come after the others. In an open region's strip, an argument with no line at all is named only when it is the focus or pinned.                                                                                                                                                                                                      |
| Grey name in a strip                              | An argument that nothing in the region uses.                                                                                                                                                                                                                                                                                                                                                                                                |
| Underlined name in a strip                        | A [pinned](#pin) argument.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Name in a role colour in a strip                  | An argument with a role, in that role's colour; green for the focus.                                                                                                                                                                                                                                                                                                                                                                        |
| _start_, _step_, _end_ in italics in a strip      | The operands of an open `scf.for`, beside their lines, each in the colour of the value it is set to. Each stands for that value's node: hover one for `step = %c1`, and click, double-click, middle-click or right-click it as you would the value.                                                                                                                                                                                         |
| Pushpin before the label                          | A [pinned](#pin) op.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Second, smaller grey line (`check · bug 12 · +1`) | The node's [tags](#tags): as many as fit, then how many more. A tag longer than 16 characters is cut to 15 and an ellipsis. On an open region op the line is in the box's header. The tooltip lists them all.                                                                                                                                                                                                                               |
| White outline just outside the border, 2px        | One of the ops of the [co-focus](#co-focus); black in light themes, 3px on the node the colours are about. Lines into the op end on the outline. The colour is `mlirPassLens.groupMark` ([Theme colours](#theme-colours)).                                                                                                                                                                                                                  |
| Blue solid outline against the border, 2px        | A node marked with **Ctrl+click** (**Cmd+click** on macOS), outside the co-focus outline if it has one. The blue is the theme's focus border colour. It shows in exports.                                                                                                                                                                                                                                                                   |
| Short tick across the top edge                    | An op written with `ins(…)` and `outs(…)`, such as `linalg.generic`: the `ins` lines end left of the tick and the `outs` lines right of it. A second tick comes before operands in neither group. A group with no operands still gets a little room, so the tick shows it is empty. On an open op the tick stays on the top edge, over the strip. `mlirPassLens.graph.insAndOuts` set to `free` drops the tick (see [Settings](#settings)). |
| ▲ above and ▼ below, near the right end           | Way arrows: expand the producers or the consumers ([Expand and collapse](#expand-and-collapse)). They show while the pointer is on the node, on the node the colours are about, and on an open box while the pointer is inside it, and only for a way the op can be expanded. Filled: a click expands. Hollow: that way is expanded, and a click collapses it. Exports leave them out.                                                      |
| Whole node, or line, at 35% opacity               | Faded: off the [trace](#trace-to-focus) while there is one, a hidden node drawn by _Show Hidden Nodes_ ([Hide and unhide](#hide-and-unhide)), or not at an end of a picked line (see [Line box](#line-box)).                                                                                                                                                                                                                                |

![An open scf.for box: the strip naming the loop's arguments, the start, step and end lines joining into the loop variable, and the dashed carried line from scf.yield meeting the argument's line under the strip](images/guide/20-scf-for.png)

![An open scf.while with its before and do sections, each with its own strip, before above do](images/guide/21-sections.png)

### Legend: lines

| Style                                                  | Colour                                                       | Meaning                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Solid, 1.2px, arrowhead                                | Grey                                                         | A value flows: to an op that uses it, into a region as the value of an argument, out of a region from its terminator to the op's result, or a memref modified in a region out of it (hover: `%m, modified in the region`).                                                         |
| Solid, 2px                                             | Editor text colour                                           | A line of the node the colours are about, to or from one of its direct neighbours.                                                                                                                                                                                                 |
| Dashed 6/4                                             | Grey                                                         | Carried: a value a loop passes to its next iteration, from `scf.yield` back to the loop's argument, or from `scf.condition` into `do`. Also next iteration: what an iteration leaves in a memref for an op in the next one. Hover: `%m, as this iteration leaves it for the next`. |
| Dotted 1.5/3                                           | Grey                                                         | Capture: a value defined outside a region and used inside it.                                                                                                                                                                                                                      |
| Round dots, 2.4px (3.2px on the selected node's lines) | Orange-brown                                                 | Memory: a change to a memref that the line of the name used doesn't show, because it was made under another name or by an op the memref has no line into. Hover: `%m, modified`, or `%m, modified as %s`.                                                                          |
| Short dotted stub from an op's bottom, named           | Orange-brown                                                 | The op modifies a memref it doesn't return. The stub starts with an arrowhead pointing out, and the memref's line goes on from its end.                                                                                                                                            |
| Arrowhead on a line into an op                         | Orange-brown                                                 | The op modifies that memref.                                                                                                                                                                                                                                                       |
| Solid, 2.6px (3.4px for memory)                        | Blue                                                         | A picked line (see [Line box](#line-box)).                                                                                                                                                                                                                                         |
| Dot, radius 3.5                                        | Grey; orange-brown where a memory line parts from the others | A junction: a value's line branches to its uses, a loop's `start`, `step` and `end` join into its variable, or a carried line meets its argument's line.                                                                                                                           |
| Italic name beside a line                              | Grey                                                         | The value on the line: each result of an op with several (`%r#0`), a value a terminator passes two ways, and the memref of a change's stub.                                                                                                                                        |

On a linked or picked line, grey dots and arrowheads take the line's colour,
and its names the text colour. The orange-brown is `mlirPassLens.modifiedLine`, the blue the theme's
focus border colour (see [Theme colours](#theme-colours)).

How lines run:

- Each value leaves its op as one line, which branches to its uses at dots. The
  part several uses share is drawn once, dashed or dotted only if all of its
  lines are; a memory line doesn't count, so no dotted line runs along another.
- A line that runs on into another line has no arrowhead. A value bound to a
  region argument runs on through the strip as the argument's line. Carried and
  next-iteration lines do end in an arrowhead, where they meet the line they
  join.
- Values come into a region box at its top, one crossing per value, and split
  inside. Values leave at its bottom.
- In an `scf.for`, the carried line stays inside the loop's box: it goes up and
  meets the argument's line at a dot under the strip, before that line branches
  to the argument's uses. In an `scf.while`, the value `do` carries back comes
  up into `before` from below to do the same.
- A memref's line that runs past a region's ops is an ordinary solid line until
  it has the changes made in there. Hover: `%m, modified in the region`.
- An op that modifies a memref is an ordinary node; only the orange-brown
  arrowheads and stub show the change. The rules behind this are in
  [Memory flow](#memory-flow).

![Memory flow in the graph: orange-brown dotted lines, a detour stub with its outward arrowhead and memref name, orange-brown junction dots, and a change made under another name](images/guide/22-memory-graph.png)

### Opening a graph

- _View as Graph_ in the navigation view's title bar draws that view as a graph.
- _View as Graph_ is also in the title bar of any MLIR editor, such as a pass's
  dump or a `.mlir` file. From there it first opens a navigation view without a
  focus in place of the editor (the editor's tab closes unless it has unsaved
  changes), then its graph. A graph without a focus draws all of the IR: each
  function's ops, with the regions inside the functions closed.
- _Open in Graph_ makes the op or value at the cursor the focus, then shows the
  graph. It is in the _MLIR Pass Lens_ right-click submenu of a navigation view
  (on a line of a shown op) and of a plain MLIR editor, and is the _Graph_ link
  in the hover. In a plain editor it opens a new navigation view focused on
  it. The graph opens beside the view when the view had a focus, and as a tab
  of its own in front of it when it had none or is new. With nothing at the
  cursor it says `Put the cursor on an SSA value or an op first.`, in a plain
  editor `Put the cursor on an SSA value or an op line first.`

The graph's tab is named `Graph · ` and the view's tab name. A view has one
graph: _View as Graph_ again brings it to the front. The graph draws what the
view shows and follows every change to it, undo included; what you do in the
graph changes the view, which then redraws the graph. _Previous Pass_ and
_Next Pass_ take the graph along to the new view, in the same tab. The graph
closes when its view's tab closes; closing the graph leaves the view open.
After a window reload an open graph comes back with its view.

### How the graph shows roles and states

What the colours mean is in [3. Concepts](#3-concepts); this is how the graph
draws each one.

| State                              | How the graph draws it                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focus                              | Green tint and a 2px green border ([Legend: nodes](#legend-nodes)). Its lines to its direct neighbours are 2px, in the text colour.                                                                                                                                                                                               |
| [Probe](#probe)                    | Double-click a node to probe it: it takes the green tint and border, its direct producers turn blue and its direct consumers orange, every other node loses its colour, and the focus keeps a 1px green border. The navigation view follows. Double-click the focus to see only its direct neighbours, and again for all of them. |
| [Trace](#trace-to-focus)           | While the colours are about the focus, only the ops on the trace are coloured, and everything off it fades.                                                                                                                                                                                                                       |
| [Co-focus](#co-focus)              | Each of its ops has the co-focus outline. While the colours are about the focus and there is no trace, only those ops, and what is shown in their regions, are coloured.                                                                                                                                                          |
| [Hidden](#hide-and-unhide)         | _Show Hidden Nodes_ draws hidden nodes and their lines faded. A hidden node can't be probed or marked; its menu has only _Unhide_.                                                                                                                                                                                                |
| [Pinned](#pin) and [tagged](#tags) | The pushpin and the tag line ([Legend: node marks](#legend-node-marks)).                                                                                                                                                                                                                                                          |

![A probed node in the graph with its direct producers and consumers coloured, the focus keeping its green border, and the node's tooltip](images/guide/24-graph-probe.png)

![The co-focus: white outlines in the graph beside the matching bars in the navigation view, and the status bar message](images/guide/28-co-focus.png)

### Mouse and keyboard

| Action                                           | What it does                                                                                                                                                                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Click a node                                     | Shows its code: the navigation view goes to it when the view is visible, or the [code panel](#code-panel) opens below the graph. No colours change. Marks are cleared.                                                                |
| Click a chevron (▸ or ▾)                         | Opens or closes the region.                                                                                                                                                                                                           |
| Click a way arrow (▲ or ▼)                       | Expands or collapses the producers or consumers.                                                                                                                                                                                      |
| Click empty space                                | With picked lines, lets go of them and does nothing else. Otherwise clears the marks and the probe, and clears the trace if there is one. Inside the probed op's own open box it clears only the marks, so you can look around in it. |
| Click a line                                     | Nothing.                                                                                                                                                                                                                              |
| Double-click a node                              | [Probes](#probe) it.                                                                                                                                                                                                                  |
| Double-click a line                              | Picks it, or lets go of it if it is picked (see [Line box](#line-box)).                                                                                                                                                               |
| Middle-click a node                              | _Focus Here_. Nothing on the focus or a hidden node.                                                                                                                                                                                  |
| **Ctrl+click** (**Cmd+click** on macOS)          | Marks a node, or unmarks it. Right-click a marked node to act on all of them. On macOS, **Ctrl+click** opens the menu.                                                                                                                |
| Right-click                                      | Opens a [menu](#right-click-menus).                                                                                                                                                                                                   |
| Drag                                             | Pans.                                                                                                                                                                                                                                 |
| Wheel or touchpad scroll                         | Zooms around the pointer, from 0.02× to 4×.                                                                                                                                                                                           |
| **Escape**                                       | Lets go of the picked lines, and closes an open menu.                                                                                                                                                                                 |
| **Ctrl+Z** (**Cmd+Z**)                           | Undo in the view ([Undo and redo](#undo-and-redo)).                                                                                                                                                                                   |
| **Ctrl+Y** or **Ctrl+Shift+Z** (**Cmd+Shift+Z**) | Redo.                                                                                                                                                                                                                                 |

The undo and redo keys work while the graph has the keyboard. After a change
made in the graph, the graph takes the keyboard back.

### Line box

Double-click a line to see what it links. The line turns blue, the nodes at
its two ends keep their colours, and everything else fades. On a line that
branches, the part before a dot picks every branch, and a branch picks itself
and the part back to its producer. Double-click other lines to pick them too,
and a picked line again to let go of it alone.

While the pointer is on a picked line, a box beside it names what the line
links, so you can read it when the ends are off screen:

```text
%r:2 = scf.for
  ↓ %r#0
%out = arith.addf
```

The first row is the producer, then `↓` and the value, then each consumer. On a
memref's line with a hover of its own ([Legend: lines](#legend-lines)) the
value row is that hover's text. A note in italics follows a row where the op
alone doesn't say enough:

| Note                                    | Where                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `argument of <op>`                      | The producer or consumer is a region argument of that op.                               |
| `argument of <op>, next iteration`      | A value carried back round the loop to that argument.                                   |
| `as its start` / `step` / `end`         | The line ends at a loop's `start`, `step` or `end`.                                     |
| `result of <op>`                        | A terminator hands the value out as that op's result; the row names the result.         |
| `used in its region`                    | A capture: the op uses the value only inside its region.                                |
| `out of its region` / `past its region` | A memref modified in the region goes out of it, or its line runs past the region's ops. |

On a part two picked lines share, the box is for the one picked first. The
lines stay picked until you click empty space or press **Escape**, or the graph
is drawn again; the focus, probe and trace stay as they are. An export shows
the lines picked, without the box.

![Two picked lines in blue with everything else faded, and the line box naming the producer, the value and its consumers](images/guide/23-picked-lines.png)

### Right-click menus

Right-click a node for its menu:

| Item                                                                                               | Shows                                                                                       |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| _▲ Levels_ and _▼ Levels_: _1_ · _3_ · _5_ · _All_ · _Custom…_                                     | On the focus, for each way it can be expanded ([Expand and collapse](#expand-and-collapse)) |
| _Focus Here_                                                                                       | On any node but the focus                                                                   |
| _Show Only This Node_                                                                              | Always ([Narrowing a graph](#narrowing-a-graph))                                            |
| _Trace to Focus_                                                                                   | On any node but the focus, when there is a focus                                            |
| _Hide_                                                                                             | On any node but the focus                                                                   |
| _Pin_ or _Unpin_                                                                                   | Always                                                                                      |
| _Add Tag…_                                                                                         | Always                                                                                      |
| _Edit Tags…_                                                                                       | On a tagged node                                                                            |
| _Clear Trace_                                                                                      | On a node of the trace                                                                      |
| _Open Region_ or _Close Region_                                                                    | On a closed or open region op                                                               |
| _Collapse Sub-Regions_, _Collapse All Sub-Regions_, _Expand Sub-Regions_, _Expand All Sub-Regions_ | On an op with region ops inside, each when it would change something ([Regions](#regions))  |
| _Unfocus_                                                                                          | On the focus                                                                                |

A hidden node drawn by _Show Hidden Nodes_ has only _Unhide_. Right-click one
of several marked nodes for _Hide N Nodes_, _Pin N Nodes_ and _Unpin N Nodes_,
each counting the nodes it would change; the focus is never hidden. One undo
takes the step back.

Right-click empty space for the view's menu:

| Item                                                                               | Shows                                                                                                                |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The four sub-region items                                                          | Inside an open box: for that op, as on its node                                                                      |
| _Collapse Regions_, _Collapse All Regions_, _Expand Regions_, _Expand All Regions_ | Outside every box: for the whole graph, starting at the outermost ops                                                |
| _Show Whole Graph_                                                                 | Always                                                                                                               |
| _Show Only Focus_, _Show Only Producers and Consumers_, _Unfocus_                  | With a focus ([Narrowing a graph](#narrowing-a-graph), [Reset, unfocus and new views](#reset-unfocus-and-new-views)) |
| _Unpin All_                                                                        | With a pinned node                                                                                                   |
| _Show Hidden Nodes_ or _Hide Hidden Nodes_, _Unhide All_                           | With hidden nodes                                                                                                    |
| _Center on Focus_                                                                  | With a focus: moves the focus to the middle and keeps the zoom                                                       |
| _Center on Graph_                                                                  | Always: fits the whole graph in the window; one too large for that goes to its top, at 1:1                           |

Choosing an item, a click outside the menu or **Escape** closes it.

![The menu of a node and the menu of empty space](images/guide/25-graph-menus.png)

### Node tooltip

Hover a node for its tooltip. It has, each when it applies:

1. its badge and what it means, as neighbouring shades are hard to tell apart:
   `▲2  Producer, 2 steps before the focus`, `▼1.2  Consumer, in the region of an op 1 step after the focus`,
   `↻1  On a loop through the focus: 2 steps before it, 1 step after it`,
   `◇  Related: neither a producer nor a consumer of the focus`
   ([Legend: levels](#legend-levels));
2. `Co-focus: one of the ops the focus became in this pass`;
3. `Pinned`;
4. `Tags:` and every tag in full;
5. the op as written, without locations, cut at 600 characters; for an
   argument, `%arg: argument of <op>`;
6. `ins:` and `outs:` with their values, on an op with `ins(…)` and `outs(…)`;
7. each value with its type, `%0 : tensor<4xf32>`.

A way arrow's tooltip says what a click does (`Expand Producers`,
`Collapse Consumers`). A loop's `start`, `step` or `end` starts with the value
it is set to (`step = %c1`) and goes on with that value's tooltip. A memref's
line has its own hover ([Legend: lines](#legend-lines)).

### Code panel

When the navigation view isn't visible in any editor group, a click on a node
shows its code in a panel along the bottom of the graph, up to 40% of its
height. The panel's header has the node's label, _Wrap_, which wraps long
lines and is remembered by the graph (also over a window reload), and ×, which
closes it.

- The code is the op as written, its regions included, without locations and
  without the indentation all its lines share. After 400 lines it stops, with
  `… N more lines`.
- The definitions of the aliases it uses (`#map = affine_map<…>`) follow, under
  a dashed rule.
- Region arguments have the navigation view's hints (`%in: f32 ← %3`), unless
  `editor.inlayHints.enabled` is `off` or `offUnlessPressed`. Copied code has
  no hints.
- The code is coloured as the editor colours MLIR when an MLIR language
  extension is installed, and follows theme changes (see
  [Syntax colours in the code panel](#syntax-colours-in-the-code-panel)).

The panel closes when its node is no longer drawn.

![The code panel under the graph, with the Wrap button, hints on region arguments, and alias definitions under a dashed rule](images/guide/26-code-panel.png)

### Title bar and export

| Button            | Command                                                            | Shows             |
| ----------------- | ------------------------------------------------------------------ | ----------------- |
| ←                 | _Previous Pass_ ([6. Step through passes](#6-step-through-passes)) | Always            |
| →                 | _Next Pass_                                                        | Always            |
| Map               | _Show Whole Graph_                                                 | Always            |
| Filter            | _Show Only Producers and Consumers_                                | With a focus      |
| Eye / crossed eye | _Show Hidden Nodes_ / _Hide Hidden Nodes_                          | With hidden nodes |
| Export            | _Export Graph_ submenu                                             | Always            |

_Show Whole Graph_ adds the rest of the IR around the focus. The focus and its
expansions stay, regions open now stay open, those around what was shown open
too, and the rest are closed. Hidden ops come back. The graph stays whole when
you focus another op, until [Show Only Producers and Consumers](#narrowing-a-graph),
_Show Only Focus_, a number of _Levels_ or _Reset View_ narrows it.

![A whole graph before and after Show Only Producers and Consumers, with the filter button in the graph's title bar](images/guide/29-show-only-producers-consumers.png)

_Export Graph_ has _Save as SVG (Transparent)…_, _Save as SVG (Light)…_,
_Save as SVG (Dark)…_, the same three for PNG, and _Copy as PNG (Transparent)_,
_Copy as PNG (Light)_ and _Copy as PNG (Dark)_.

- An export is the whole graph, also the parts outside the window, with a 16px
  margin. Transparent uses the current theme without a background. Light and
  Dark use the current theme when it is of that kind; otherwise they use the
  colours of VS Code's default light or dark theme and the extension's default
  colours.
- It shows what the graph shows: colours, fades, marks and picked lines. It
  leaves out the way arrows, the line box, tooltips and menus.
- A PNG is drawn at twice the size, or less where a very large graph would
  pass the browser's limits for an image.
- _Save as…_ proposes a file named after the view, beside the dump: the view
  `%3 · canonicalize.mlir` saves as `3-canonicalize.svg`.
- A copy says `Graph copied as PNG` in the status bar. A failure shows
  `Save as SVG failed:`, `Save as PNG failed:` or `Copy as PNG failed:` and the
  reason, such as `the graph has not been drawn.` while the size guard shows.

### Large graphs

A view that shows more than 1,000 nodes isn't drawn at once. The graph shows
`This graph has N nodes, more than 1,000. Laying it out may take a few seconds,
during which this panel does not respond.` with two buttons:

- _Draw anyway_ draws it. The graph then draws large views without asking
  until its tab closes or the window reloads.
- _Show Only Focus_, shown when there is a focus, leaves only the focus and the
  pinned ops ([Narrowing a graph](#narrowing-a-graph)).

Over 500 nodes, `Laying out N nodes…` shows at the bottom left while the
layout runs. If the layout fails, `Graph layout failed:` and the reason show
there in red.

When the graph is drawn again, nodes that moved glide to their new place and
new ones fade in, over a quarter of a second. This is off for drawings of more
than 1,000 boxes, and when the system asks for reduced motion.

![The size guard: the warning with Draw anyway and Show Only Focus](images/guide/27-size-guard.png)

### First view

A new graph shows all of the drawing, fitted to the window and never larger
than 1:1. When fitting would make it smaller than 0.1×, it shows the focus in
the middle at 1:1 instead, if there is a focus. When the graph is drawn again,
the focus stays where it was on screen; a new focus that wasn't drawn before is
moved to the middle; without a focus, the node you last clicked or right-clicked
stays where it was. Panning and zooming are never undo steps.

## 6. Step through passes

_Previous Pass_ (←) and _Next Pass_ (→), in the title bar of a navigation view or of its
graph, open the same view on the neighbouring pass, focused on what the focus became
there. The new view takes the old one's place in its tab group. It shows as many levels
of producers and consumers as the old one did, stays whole if the graph was whole, and
keeps the IR collapsed if it was. An open graph goes along and shows the new pass; a step
from the graph gives the keyboard back to it, ready for the next step.

![After Next Pass: the view and graph in the next pass, focused on the same dispatch region, now %15, with the status bar message](images/next-pass.png)

### Which pass is next

A step skips the passes that would show nothing new for the op:

- From a dump opened from the pass list, it walks the pass list's entries and skips
  containers and unchanged passes ([section 2](#2-pass-list-and-diffs)). With
  `mlirPassLens.showUnchangedPasses` on (_Show Unchanged Passes_ in the pass list), it
  stops at unchanged passes too.
- From a file of dumps opened as a plain file, it walks the dumps between its headers and
  skips those whose text is the same as the current one, apart from locations and trailing
  whitespace.
- Either way it stops only at a pass that ran on the same op, on an op around it, or on an
  op inside it (a module and a function in it), never on a sibling, such as another
  function.

With nothing left that way, the message is _No later pass changed this IR._ or _No
earlier pass changed this IR._

### How the focus is followed

The new view's focus is found in this order:

1. By location: the op with the same `loc(...)` in the new dump. This needs a dump printed
   with `--mlir-print-debuginfo`, and finds an op that was renamed or moved.
2. By fused location: the op is gone, and its location is part of a `loc(fused[...])` in
   the new dump; or the other way round, the op has a fused location and the new dump has
   ops at its parts.
3. By op name and position: the op of the same name in the same place among the ops of
   that name, when the pass kept their number; otherwise the op of that name nearest to
   the same place in the text.

A focused value maps to the same result of the op found, or to the same argument of its
region. When the focus was nested in an op at the same location and the new dump has
nothing that deep there, the op around it stands for it.

When the pass turned the op into several at its location, or stepping back finds several
ops that one fused op was made of, they all become the [co-focus](#co-focus), drawn as in
[line decorations](#legend-line-decorations) and [node marks](#legend-node-marks).

For eight seconds the status bar says how the focus was found, naming the pass the step
came from:

| Status bar                                                      | How                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `Focus followed from <pass> by location`                        | One op at the same location.                                            |
| `Focus followed from <pass> by fused location`                  | One op at a location fused with the focus's.                            |
| `Focus followed from <pass> by op name and position`            | No location to go by; matched by name and place.                        |
| `Focus followed from <pass>: 3 ops at this location`            | A co-focus of three ops, all the ops at the location.                   |
| `Focus followed from <pass>: 2 of 4 ops at this location`       | A co-focus of two; the other two ops there were left alone by the pass. |
| `Focus followed from <pass>: 3 of 4 ops at this fused location` | The same, for a fused location.                                         |

When no op has the focus's location or name, the message is _`<pass>` has no op matching
`<focus>`._, naming the new pass and the focus, with _Open Without Focus_, which opens the
new pass in a view with no focus. A view without a focus steps to the next pass without a
focus, and the status bar says nothing.

## 7. Reference

### Commands

The commands are in the _MLIR Pass Lens_ category of the Command Palette. The tables give
each command's title as it appears, where its buttons and menu items are, and when the
palette offers it. "A navigation view" means its editor is the active one, "a graph" that its
tab is active, and "an MLIR editor" any editor on a `.mlir` file or in the MLIR language.
"Right-click" in a navigation view means the _MLIR Pass Lens_ submenu of its right-click
menu.
The graph's own right-click menus are in [section 5](#5-graph-view).

#### Commands for opening and the pass list

| Command                 | Menus and buttons                                                                                                                                                                                  | Command Palette                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| _Open Dump File…_       | Empty pass list; pass list `…` menu with a dump open; Explorer right-click → _MLIR Pass Lens_ on a file                                                                                            | Always                         |
| _Open Dump Folder…_     | Empty pass list; pass list `…` menu with a dump open; Explorer right-click → _MLIR Pass Lens_ on a folder                                                                                          | Always                         |
| _Open Recent Dump…_     | Empty pass list (as _Open Recent…_) when there are recent dumps; pass list `…` menu with a dump open                                                                                               | Always                         |
| _Show Dump Flags_       | Empty pass list (as _Dump flags to use_)                                                                                                                                                           | Always                         |
| _Show Tutorial_         | Empty pass list (as _Tutorial_)                                                                                                                                                                    | Always                         |
| _Show User Guide_       | Empty pass list (as _User guide_)                                                                                                                                                                  | Always                         |
| _Open as Dump File_     | Empty pass list (as _Open Current File_) when the active tab is an `.mlir` file on disk; MLIR editor right-click → _MLIR Pass Lens_, for a file on disk with a dump header that isn't open already | In an MLIR editor              |
| _Reload_                | Pass list title bar with one dump open; button and right-click on each header with several                                                                                                         | With a dump open               |
| _Close Dump_            | Pass list title bar with one dump open; button and right-click on each header with several                                                                                                         | With a dump open               |
| _Filter_                | Pass list title bar, with a dump open                                                                                                                                                              | Always                         |
| _Clear Filter_          | Pass list title bar, while filtering                                                                                                                                                               | While filtering                |
| _Group By…_             | Pass list `…` menu                                                                                                                                                                                 | With a dump open               |
| _Show Unchanged Passes_ | Pass list title bar (eye), while they are hidden                                                                                                                                                   | With a dump open, while hidden |
| _Hide Unchanged Passes_ | Pass list title bar (crossed-out eye), while they are shown                                                                                                                                        | With a dump open, while shown  |
| _Collapse All_          | Pass list `…` menu                                                                                                                                                                                 | With a dump open               |
| _Open After_            | Right-click a pass that has an After                                                                                                                                                               | With a dump open               |
| _Open Before_           | Right-click a pass that has a Before and an After                                                                                                                                                  | With a dump open               |
| _Reveal in File_        | Right-click a pass                                                                                                                                                                                 | With a dump open               |
| _Save Pass As…_         | Right-click a pass; title bar of a dump document (not in a diff)                                                                                                                                   | With a dump open               |

From the Command Palette, the commands on a pass act on the pass selected in the list, or say
`Select a pass in the pass list first.`

#### Commands for diffs

| Command                 | Menus and buttons                                                                      | Command Palette                                                             |
| ----------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| _Diff with Previous_    | Button on every pass; right-click a pass                                               | With a dump open                                                            |
| _Diff Before / After_   | Button on a pass with a Before and an After; right-click it                            | With a dump open                                                            |
| _Compare Selected_      | Right-click a pass while two are selected                                              | With a dump open; it says `Select exactly two passes to compare.` otherwise |
| _Select for Compare_    | Right-click a pass                                                                     | With a dump open                                                            |
| _Compare with Selected_ | Right-click a pass while one is marked                                                 | While a pass is marked                                                      |
| _Strip Locations_       | Title bar of a diff the extension opened, when a side has locations and they are shown | Outside navigation views, while locations are shown in diffs                |
| _Show Locations_        | Same place, while they are stripped                                                    | Outside navigation views, while they are stripped                           |

#### Commands in navigation views

| Command                 | Menus and buttons                                                                                            | Command Palette                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| _Navigate Value_        | MLIR editor right-click → _MLIR Pass Lens_, outside navigation views                                         | In an MLIR editor                                |
| _Navigation View_       | Title bar of an MLIR editor that is not a navigation view or a diff                                          | In an MLIR editor that is not a navigation view  |
| _Raw Dump_              | Navigation view title bar                                                                                    | In a navigation view                             |
| _Previous Pass_         | Title bar of a navigation view or a graph                                                                    | In a navigation view or a graph                  |
| _Next Pass_             | Title bar of a navigation view or a graph                                                                    | In a navigation view or a graph                  |
| _Collapse IR_           | Navigation view title bar when the view has a focus; right-click; both while the IR is shown in full         | In a navigation view, while shown in full        |
| _Show All IR_           | Navigation view title bar and right-click, while the IR is collapsed                                         | In a navigation view, while collapsed            |
| _Hide Locations_        | Navigation view title bar and right-click, when the dump has locations and they are shown                    | Same                                             |
| _Show Locations_        | Same places, while they are hidden                                                                           | Same                                             |
| _Expand Producers_      | Right-click, when the op at the cursor has producers to expand                                               | In a navigation view                             |
| _Expand This Operand_   | Right-click, on an operand that can be expanded                                                              | In a navigation view                             |
| _Expand Consumers_      | Right-click, when the op at the cursor has consumers to expand                                               | In a navigation view                             |
| _Collapse Producers_    | Right-click, when the op's producers are expanded                                                            | In a navigation view                             |
| _Collapse This Operand_ | Right-click, on an expanded operand                                                                          | In a navigation view                             |
| _Collapse Consumers_    | Right-click, when the op's consumers are expanded                                                            | In a navigation view                             |
| _Open Region_           | Right-click, on an op whose region can be opened                                                             | Same                                             |
| _Close Region_          | Right-click, on an op whose region is open                                                                   | Same                                             |
| _Focus Here_            | Right-click, on anything but the focus                                                                       | In a navigation view                             |
| _Unfocus_               | Right-click, when the view has a focus                                                                       | In a graph, or in a navigation view with a focus |
| _Probe / Clear Probe_   | Right-click, on an op or value                                                                               | In a navigation view                             |
| _Open in Graph_         | MLIR editor right-click → _MLIR Pass Lens_ outside navigation views; in a navigation view, on an op or value | In an MLIR editor                                |
| _Hide_                  | Right-click, on an op that is neither the focus nor hidden                                                   | In a navigation view                             |
| _Unhide_                | Right-click, on a hidden op shown by _Show Hidden Nodes_                                                     | Same                                             |
| _Unhide All_            | Right-click, when the view has hidden ops                                                                    | Same                                             |
| _Show Hidden Nodes_     | Right-click in a navigation view with hidden ops; graph title bar (eye) when the graph has hidden nodes      | Same, while they aren't shown                    |
| _Hide Hidden Nodes_     | Same places, while they are shown                                                                            | Same, while they are shown                       |
| _Open in New View_      | Right-click                                                                                                  | In a navigation view                             |
| _Reset View_            | Navigation view title bar; right-click                                                                       | In a navigation view                             |
| _Undo_                  | Navigation view `…` menu; right-click. Greyed out with nothing to undo                                       | In a navigation view                             |
| _Redo_                  | Navigation view `…` menu; right-click. Greyed out with nothing to redo                                       | In a navigation view                             |
| _Reveal in Source_      | Navigation view `…` menu; right-click                                                                        | In a navigation view                             |
| _Trace to Focus_        | Right-click, on anything but the focus                                                                       | In a navigation view                             |
| _Next Connection_       | Right-click, when the trace found several meeting points or common sources                                   | Same                                             |
| _Clear Trace_           | Navigation view title bar; right-click; both while there is a trace                                          | Same                                             |

What each does is in [section 3](#3-concepts) and [section 4](#4-navigation-view). The
status bar item `◆ <op>` opens _Navigation View Actions_, a picker of the view's actions.

#### Commands in graphs

| Command                                                                     | Menus and buttons                                                        | Command Palette         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------- |
| _View as Graph_                                                             | Title bar of a navigation view, and of an MLIR editor that is not a diff | In an MLIR editor       |
| _Show Whole Graph_                                                          | Graph title bar                                                          | In a graph              |
| _Show Only Producers and Consumers_                                         | Graph title bar (filter icon), when the graph has a focus                | In a graph with a focus |
| _Save as SVG (Transparent)…_, _Save as SVG (Light)…_, _Save as SVG (Dark)…_ | Graph title bar → _Export Graph_                                         | In a graph              |
| _Save as PNG (Transparent)…_, _Save as PNG (Light)…_, _Save as PNG (Dark)…_ | Graph title bar → _Export Graph_                                         | In a graph              |
| _Copy as PNG (Transparent)_, _Copy as PNG (Light)_, _Copy as PNG (Dark)_    | Graph title bar → _Export Graph_                                         | In a graph              |

What each does is in [section 5](#5-graph-view).

### Keys

The macOS column is empty where the key is the same. All keys but **Ctrl+Alt+N** work only
with the keyboard focus in a navigation view's text, or in a graph where the table says
so.

| Key                | macOS           | Command               | Where                                                            |
| ------------------ | --------------- | --------------------- | ---------------------------------------------------------------- |
| **Ctrl+Alt+N**     | **Cmd+Alt+N**   | _Navigate Value_      | An MLIR editor with the keyboard focus, outside navigation views |
| **Alt+Up**         |                 | _Expand Producers_    | Navigation view                                                  |
| **Alt+Down**       |                 | _Expand Consumers_    | Navigation view                                                  |
| **Alt+Shift+Up**   |                 | _Collapse Producers_  | Navigation view                                                  |
| **Alt+Shift+Down** |                 | _Collapse Consumers_  | Navigation view                                                  |
| **Enter**          |                 | _Focus Here_          | Navigation view                                                  |
| **Space**          |                 | _Probe / Clear Probe_ | Navigation view                                                  |
| **Alt+Enter**      |                 | _Open in New View_    | Navigation view, while the find box is closed                    |
| **F12**            |                 | _Go to Definition_    | Navigation view                                                  |
| **Ctrl+Z**         | **Cmd+Z**       | _Undo_                | Navigation view                                                  |
| **Ctrl+Y**         | **Cmd+Shift+Z** | _Redo_                | Navigation view                                                  |
| **Ctrl+Shift+Z**   |                 | _Redo_                | Navigation view                                                  |
| **Ctrl+Z**         | **Cmd+Z**       | _Undo in Graph_       | A graph                                                          |
| **Ctrl+Y**         | **Cmd+Shift+Z** | _Redo in Graph_       | A graph                                                          |
| **Ctrl+Shift+Z**   |                 | _Redo in Graph_       | A graph                                                          |

Undo and redo in a graph act on its navigation view's history ([Undo and redo](#undo-and-redo)).
Mouse actions and **Esc** in the graph are in [section 5](#5-graph-view). Rebind any of
these in _Preferences: Open Keyboard Shortcuts_ by searching for `mlirPassLens`.

### Settings

Each setting is shown with its id, type and default, then an example for `settings.json`.

#### `mlirPassLens.passListGrouping`

String, one of `auto`, `flat`, `scope`, `phase`, `phase-scope`. Default `auto`. How the pass
list is grouped ([Grouping](#grouping)): `auto` is `phase-scope` when a phase profile applies
and `scope` otherwise. _Group By…_ writes it.

```json
"mlirPassLens.passListGrouping": "flat"
```

#### `mlirPassLens.phaseProfiles`

List of profiles. Default `[]`. Phase profiles of your own ([Phases](#phases)). They are
tried before the built-in one, in order, and the first whose `detect` matches a pass argument
of a dump is used for it. A profile named `IREE` replaces the built-in one. The pass list
regroups when the setting changes.

```json
"mlirPassLens.phaseProfiles": [
  {
    "name": "Linalg to LLVM",
    "detect": "^one-shot-bufferize$",
    "phases": ["tensor", "bufferization", "loops", "llvm"],
    "rules": [
      { "match": "^linalg-(fuse|tile|generalize)", "phase": "tensor" },
      { "match": "bufferize|buffer-", "phase": "bufferization" },
      { "match": "^convert-linalg-to-(affine-)?loops$", "phase": "loops" },
      { "match": "-to-llvm$|^reconcile-unrealized-casts$", "phase": "llvm" }
    ],
    "lookAhead": 3,
    "containerPasses": "^my-pipeline-adaptor$",
    "nestedPriority": ["bufferization"],
    "restart": { "earlyUntil": "tensor", "lateFrom": "loops", "confirm": 2 }
  }
]
```

| Field             | Type and default                           | Meaning                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`            | String, required                           | Names the profile in warnings and in the line above the passes. A profile named `IREE` replaces the built-in one.                                                                                                                                                                                                             |
| `detect`          | Regex, required                            | The profile applies to a dump in which some pass argument matches.                                                                                                                                                                                                                                                            |
| `phases`          | List of strings, required, not empty       | The phase names, in pipeline order.                                                                                                                                                                                                                                                                                           |
| `rules`           | List of `{ "match", "phase" }`, required   | `match` is a regex tested against each pass argument; the first rule that matches wins. `phase` must be in `phases`. A pass no rule matches stays in the current phase, and a rule for an earlier phase than the current one is ignored, unless it starts a new run (`restart`). Before the first match the phase is `start`. |
| `lookAhead`       | Integer ≥ 1, default 3                     | A rule that moves to a later phase takes effect only if none of the next `lookAhead` − 1 passes that rules match belong to a phase before the rule's. Otherwise the pass stays in the current phase, and its tooltip says look-ahead held it back.                                                                            |
| `restart`         | `{ "earlyUntil", "lateFrom", "confirm" }`  | Detects a new run of the pipeline in the same dump. Once the current phase is `lateFrom` or later, a pass whose rule names `earlyUntil` or an earlier phase starts run 2 (then 3 …) if it and the next `confirm` − 1 passes that rules match all do. All three fields are required; `confirm` is an integer ≥ 1.              |
| `containerPasses` | Regex, optional                            | In single files, the pass arguments of passes that run a nested pipeline. Such a pass is a container only when passes were dumped inside it: between its Before and After, just before an After printed alone, or just after a Before printed alone. Tree folders know containers from their file numbers.                    |
| `nestedPriority`  | List of phases from `phases`, default `[]` | In tree folders, every dump of a top-level pass, its nested passes too, gets one phase. It is the phase of the first of those dumps whose rule names a phase in this list; else that of the top-level pass's own rule; else the phase most of the nested dumps' rules name.                                                   |

Regexes are JavaScript regular expressions, so a backslash is written `\\` in JSON. A
profile with a mistake is skipped, with one warning `Ignoring phase profile: <error>`:

| Error                                                                  | Cause                                                       |
| ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| `a profile must be an object`                                          | An entry of the list isn't `{ … }`.                         |
| `missing "name"`                                                       | No `name`, or an empty one.                                 |
| `profile "<name>": "phases" must list phase names`                     | `phases` is missing, empty or holds something not a string. |
| `profile "<name>": "detect" must be a valid regex`                     | `detect` is missing or doesn't compile.                     |
| `profile "<name>": "rules" must be a list`                             | `rules` is missing or not a list.                           |
| `profile "<name>": each rule must be an object`                        | A rule isn't `{ … }`.                                       |
| `profile "<name>": invalid rule regex "<match>"`                       | A rule's `match` is missing or doesn't compile.             |
| `profile "<name>": rule phase "<phase>" is not in "phases"`            | A rule names a phase `phases` doesn't list.                 |
| `profile "<name>": "nestedPriority" must list phases from "phases"`    | `nestedPriority` names an unknown phase.                    |
| `profile "<name>": "containerPasses" must be a valid regex`            | `containerPasses` doesn't compile.                          |
| `profile "<name>": "lookAhead" must be an integer of at least 1`       | `lookAhead` is 0, negative or not a whole number.           |
| `profile "<name>": "restart" must be an object`                        | `restart` isn't `{ … }`.                                    |
| `profile "<name>": "restart.earlyUntil" must be a phase`               | `earlyUntil` is missing or not in `phases`.                 |
| `profile "<name>": "restart.lateFrom" must be a phase`                 | `lateFrom` is missing or not in `phases`.                   |
| `profile "<name>": "restart.confirm" must be an integer of at least 1` | `confirm` is missing, below 1 or not a whole number.        |

#### `mlirPassLens.showUnchangedPasses`

Boolean. Default `false`. Lists unchanged passes and containers
([Unchanged passes and containers](#unchanged-passes-and-containers)). The eye in the pass
list's title bar writes it.

```json
"mlirPassLens.showUnchangedPasses": true
```

#### `mlirPassLens.diff.stripLocations`

Boolean. Default `true`. Removes `loc(...)` and `#loc` lines from both sides of the diffs the
extension opens ([Diffs](#diffs)). _Strip Locations_ and _Show Locations_ in a diff's title
bar write it.

```json
"mlirPassLens.diff.stripLocations": false
```

#### `mlirPassLens.navigation.openBeside`

Boolean. Default `false`. Opens navigation views in the editor group beside the source,
instead of in the same group.

```json
"mlirPassLens.navigation.openBeside": true
```

#### `mlirPassLens.navigation.memoryFlow`

Boolean. Default `true`. Follows data through memref buffers: an op that uses a memref
depends on the op that last modified it ([Memory flow](#memory-flow)). A change applies to
navigation views opened after it.

```json
"mlirPassLens.navigation.memoryFlow": false
```

#### `mlirPassLens.navigation.hideLocations`

Boolean. Default `false`. Hides `loc(...)` and folds the `#loc` lines in every navigation
view. _Hide Locations_ and _Show Locations_ in a view's title bar write it.

```json
"mlirPassLens.navigation.hideLocations": true
```

#### `mlirPassLens.trace.skipTrivialSources`

Boolean. Default `true`. When _Trace to Focus_ looks for a common source of two ops that
aren't connected ([Trace to Focus](#trace-to-focus)), it passes over ops without operands,
such as constants, and function arguments.

```json
"mlirPassLens.trace.skipTrivialSources": false
```

#### `mlirPassLens.graph.quotedNameOps`

Object, op name → attribute name. Ops that wrap another op by name, which the graph labels by
that name: `%1 = torch.operator "onnx.Relu"(%0)` shows as `%1 = "onnx.Relu"`. The attribute
is the one that holds the name in the generic form. The default:

```json
"mlirPassLens.graph.quotedNameOps": {
  "torch.operator": "name",
  "emitc.call_opaque": "callee",
  "llvm.call_intrinsic": "intrin",
  "pdl.operation": "opName",
  "pdl_interp.create_operation": "name"
}
```

Your entries are added to these. Set an op to `null` to label it by its own name again:

```json
"mlirPassLens.graph.quotedNameOps": {
  "my_dialect.call_named": "callee",
  "torch.operator": null
}
```

#### `mlirPassLens.graph.insAndOuts`

String, one of `ordered`, `grouped`, `free`. Default `grouped`. Where the lines into an op
with `ins(…)` and `outs(…)`, such as `linalg.generic`, end in the graph
([section 5](#5-graph-view)):

| Value     | Lines                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| `ordered` | The `ins` lines end left of a tick on the op's top edge and the `outs` lines right of it, each in operand order. |
| `grouped` | The same two groups, each in the order that crosses fewest lines.                                                |
| `free`    | No tick: the lines end where they cross fewest others. The op's hover still names its `ins` and `outs`.          |

```json
"mlirPassLens.graph.insAndOuts": "ordered"
```

### Theme colours

The extension adds these colours to the theme. Their defaults:

| Colour id                          | Used for                                                                                                                  | Dark        | Light       | High contrast | High contrast light |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------- | ------------- | ------------------- |
| `mlirPassLens.phaseIconForeground` | The phase icon in the pass list                                                                                           | `#4ec9b0`   | `#16825d`   | `#4ec9b0`     | `#16825d`           |
| `mlirPassLens.focusBackground`     | Line background of the focus in a navigation view; fill of the focus, or of the probed node, in the graph                 | `#3fb95030` | `#1a7f3726` | `#3fb95040`   | `#1a7f3726`         |
| `mlirPassLens.focusForeground`     | The focus badge and scrollbar mark, the focus's outline while another node is probed, and the focus's border in the graph | `#3fb950`   | `#1a7f37`   | `#56d364`     | `#1a7f37`           |
| `mlirPassLens.relatedBackground`   | Line background of related ops in a navigation view                                                                       | `#8080801f` | `#8080801f` | `#80808040`   | `#8080801f`         |
| `mlirPassLens.relatedForeground`   | The related badge; the region bar of a related op, and of any op while it is dull                                         | `#a0a0a0`   | `#6a6a6a`   | `#c8c8c8`     | `#5a5a5a`           |
| `mlirPassLens.groupMark`           | The co-focus: its bar and scrollbar mark in a navigation view, its outline in the graph                                   | `#ffffff`   | `#000000`   | `#ffffff`     | `#000000`           |
| `mlirPassLens.modifiedLabel`       | The memory label `← %m as %s at line N` in a navigation view                                                              | `#dcae80`   | `#85541f`   | `#dcae80`     | `#85541f`           |
| `mlirPassLens.modifiedLine`        | The graph's memory lines, their arrowheads and junction dots                                                              | `#c4905f`   | `#b07a45`   | `#c4905f`     | `#b07a45`           |
| `mlirPassLens.traceOutline`        | Traced ops in a navigation view's scrollbar                                                                               | `#4ec9b0`   | `#16825d`   | `#4ec9b0`     | `#16825d`           |

Override them in your settings; a block named after a theme applies only to that theme:

```json
"workbench.colorCustomizations": {
  "mlirPassLens.focusBackground": "#2ea04340",
  "mlirPassLens.groupMark": "#ffd700",
  "[Default Light Modern]": {
    "mlirPassLens.modifiedLabel": "#a0522d"
  }
}
```

The producer, consumer and loop colours
([Legend: roles and colours](#legend-roles-and-colours)) are fixed: they change with the
level ([Legend: levels](#legend-levels)), which a theme colour can't express, so each has one
value for dark themes and one for light ones. The other graph nodes use the editor's colours
([Legend: nodes](#legend-nodes)). A graph exported with a _Light_ or _Dark_ background in the other kind of theme than the current one uses the defaults above,
not your overrides.

### Syntax colours in the code panel

The graph's code panel ([section 5](#5-graph-view)) colours MLIR as the editor does: with the
grammar an installed MLIR language extension contributes, such as LLVM's, and the current
colour theme's token colours. Without such an extension the code is not coloured.

- `editor.tokenColorCustomizations` applies, its shorthands (`comments`, `keywords`, …),
  `textMateRules` and blocks for one theme.
- A theme whose files can't be read, such as one installed on the local side of a remote
  window, or one written as a `.tmTheme` file, is coloured like VS Code's default theme of the
  same kind.
- Lines over 20,000 characters are left uncoloured, as the editor leaves them.

### Limits

| What                                  | Limit                                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Recent dumps                          | 10                                                                                                              |
| Graph size                            | Over 1,000 nodes the graph asks before drawing: _Draw anyway_ or _Show Only Focus_ ([section 5](#5-graph-view)) |
| Graph layout message                  | `Laying out N nodes…` over 500 nodes                                                                            |
| Graph animation                       | Off over 1,000 nodes                                                                                            |
| Graph zoom                            | 0.02× to 4×                                                                                                     |
| Op name in a graph label              | 24 characters; longer names keep their end, after `…`                                                           |
| Tag on a graph node                   | 16 characters, then `…`                                                                                         |
| Op text in a graph node's tooltip     | 600 characters                                                                                                  |
| Code panel                            | 400 lines, then `… N more lines`                                                                                |
| Location in a navigation view's hover | 400 characters                                                                                                  |
| Syntax colours in the code panel      | Lines up to 20,000 characters                                                                                   |
| Graph export                          | Fails if the graph hasn't drawn within 15 seconds                                                               |

### Known issues

There are no known open bugs. Report a bug, or ask for a feature, in
[Issues](https://github.com/omernazir-10xe/mlir-pass-lens/issues).
