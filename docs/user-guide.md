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

Icons are VS Code's own (codicons); the name is given for each. Grey text on a row means it
is shown only because _Show Unchanged Passes_ is on.

| Icon                                        | Row                                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `extensions`, teal                          | A phase. The colour is [`mlirPassLens.phaseIconForeground`](#theme-colours).                          |
| `layers`, blue                              | A run: passes on several ops, run between two passes on the op above.                                 |
| `symbol-method` (the theme's method colour) | An op that holds code: its name after the dialect ends in `func` or is `function` or `initializer`.   |
| `symbol-class` (the theme's class colour)   | Any other op.                                                                                         |
| `circle-small-filled`, a dot                | A pass on an op below the top level.                                                                  |
| `list-tree`                                 | A pass on the top-level op, or with no scope: it saw the whole program.                               |
| `file-code`                                 | The input: IR before the first header.                                                                |
| `package`                                   | A container pass. Shown only with _Show Unchanged Passes_ on.                                         |
| `error`, red                                | A failed pass.                                                                                        |
| `circle-small`, a hollow dot, grey text     | An unchanged pass, shown only with _Show Unchanged Passes_ on. On the top level it keeps `list-tree`. |
| `output`                                    | The **Log** row: text in the file that isn't IR.                                                      |
| The file icon theme's file or folder icon   | A dump's header row ([Several dumps](#several-dumps)).                                                |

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

The view's description line, beside the _Passes_ title, names the phase profile in use
(`IREE profile`), the filter (`filter: dispatch`) and how many unchanged passes are hidden
(`120 unchanged hidden`).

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
bar) shows them, in grey, with the icons in the [legend](#legend-pass-list-icons);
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

![Diff with Previous, with the Strip Locations button in the title bar](images/guide/06-diff-with-previous.png)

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

### Commands

Every command is in the _MLIR Pass Lens_ category of the Command Palette. The tables give
each command's title as it appears, where its buttons and menu items are, and when the
palette offers it. "A navigation view" means its editor is the active one, "a graph" that its
tab is active, and "an MLIR editor" any editor on a `.mlir` file or in the MLIR language.
The graph's own right-click menus are in [section 5](#5-graph-view).

#### Commands for opening and the pass list

| Command                 | Menus and buttons                                                                                                                                                                                  | Command Palette                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| _Open Dump File…_       | Empty pass list; pass list `…` menu with a dump open; Explorer right-click → _MLIR Pass Lens_ on a file                                                                                            | Always                         |
| _Open Dump Folder…_     | Empty pass list; pass list `…` menu with a dump open; Explorer right-click → _MLIR Pass Lens_ on a folder                                                                                          | Always                         |
| _Open Recent Dump…_     | Empty pass list (as _Open Recent…_) when there are recent dumps; pass list `…` menu with a dump open                                                                                               | Always                         |
| _Show Dump Flags_       | Empty pass list ("See which flags to use")                                                                                                                                                         | Always                         |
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

| Key                | macOS            | Command               | Where                                                            |
| ------------------ | ---------------- | --------------------- | ---------------------------------------------------------------- |
| **Ctrl+Alt+N**     | **Cmd+Alt+N**    | _Navigate Value_      | An MLIR editor with the keyboard focus, outside navigation views |
| **Alt+Up**         |                  | _Expand Producers_    | Navigation view                                                  |
| **Alt+Down**       |                  | _Expand Consumers_    | Navigation view                                                  |
| **Alt+Shift+Up**   |                  | _Collapse Producers_  | Navigation view                                                  |
| **Alt+Shift+Down** |                  | _Collapse Consumers_  | Navigation view                                                  |
| **Enter**          |                  | _Focus Here_          | Navigation view                                                  |
| **Space**          |                  | _Probe / Clear Probe_ | Navigation view                                                  |
| **Alt+Enter**      |                  | _Open in New View_    | Navigation view, while the find box is closed                    |
| **F12**            |                  | _Go to Definition_    | Navigation view                                                  |
| **Ctrl+Z**         | **Cmd+Z**        | _Undo_                | Navigation view                                                  |
| **Ctrl+Y**         | **Cmd+Shift+Z**  | _Redo_                | Navigation view                                                  |
| **Ctrl+Shift+Z**   | **Ctrl+Shift+Z** | _Redo_                | Navigation view                                                  |
| **Ctrl+Z**         | **Cmd+Z**        | _Undo in Graph_       | A graph                                                          |
| **Ctrl+Y**         | **Cmd+Shift+Z**  | _Redo in Graph_       | A graph                                                          |
| **Ctrl+Shift+Z**   | **Ctrl+Shift+Z** | _Redo in Graph_       | A graph                                                          |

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
| `name`            | String, required                           | Shown in the pass list's description (`Linalg to LLVM profile`).                                                                                                                                                                                                                                                              |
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
| `profile "<name>": invalid rule regex <match>`                         | A rule's `match` is missing or doesn't compile.             |
| `profile "<name>": rule phase <phase> is not in "phases"`              | A rule names a phase `phases` doesn't list.                 |
| `profile "<name>": "nestedPriority" must list phases from "phases"`    | `nestedPriority` names an unknown phase.                    |
| `profile "<name>": "containerPasses" must be a valid regex`            | `containerPasses` doesn't compile.                          |
| `profile "<name>": "lookAhead" must be an integer of at least 1`       | `lookAhead` is 0, negative or not a whole number.           |
| `profile "<name>": "restart" must be an object`                        | `restart` isn't `{ … }`.                                    |
| `profile "<name>": "restart.earlyUntil" must be a phase`               | `earlyUntil` is missing or not in `phases`.                 |
| `profile "<name>": "restart.lateFrom" must be a phase`                 | `lateFrom` is missing or not in `phases`.                   |
| `profile "<name>": "restart.confirm" must be an integer of at least 1` | `confirm` is missing, below 1 or not a whole number.        |

#### `mlirPassLens.showUnchangedPasses`

Boolean. Default `false`. Lists unchanged passes and containers, in grey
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

The producer (blue), consumer (orange) and loop (purple) colours are fixed: each fades with
its level ([Legend: levels](#legend-levels)), which a theme colour can't express, so each has
one value for dark themes and one for light ones. Graph nodes that are not the focus, a producer, a
consumer or a loop node take the editor's background and its description text colour. A graph exported with a _Light_ or
_Dark_ background in the other kind of theme than the current one uses the defaults above,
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
