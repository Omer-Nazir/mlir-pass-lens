# Reference

Lists to look things up in: commands, keys, settings, colours, limits and messages. What each
feature does is on the other pages of the [user guide](../user-guide.md).

[User guide](../user-guide.md) › Reference

## Contents

- [Commands](#commands)
- [Keys](#keys)
- [Settings](#settings)
- [Phase profiles](#phase-profiles)
- [Theme colours](#theme-colours)
- [Syntax colours in the code panel](#syntax-colours-in-the-code-panel)
- [Limits](#limits)
- [Messages](#messages)
- [Known issues](#known-issues)

## Commands

All commands are in the Command Palette under _MLIR Pass Lens_. The palette offers each one
where it can run: pass list commands with a dump open, view commands in a navigation view,
graph commands in a graph. Commands on a pass act on the pass selected in the list.

"Right-click" means the _MLIR Pass Lens_ submenu. The graph's own menus are in
[Graph](graph.md#right-click-menus).

**Opening**

| Command                                               | Where                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| _Open Dump File…_, _Open Dump Folder…_                | Empty pass list; pass list `…` menu; Explorer right-click         |
| _Open Recent Dump…_                                   | Empty pass list (as _Open Recent…_); pass list `…` menu           |
| _Open as Dump File_                                   | Empty pass list (as _Open Current File_); MLIR editor right-click |
| _Show Dump Flags_, _Show Tutorial_, _Show User Guide_ | Links in the empty pass list                                      |
| _Reload_, _Close Dump_                                | Pass list title bar with one dump; each header with several       |

**Pass list and diffs**

| Command                                          | Where                                       |
| ------------------------------------------------ | ------------------------------------------- |
| _Filter_, _Clear Filter_                         | Pass list title bar                         |
| _Show Unchanged Passes_, _Hide Unchanged Passes_ | Pass list title bar                         |
| _Group By…_, _Collapse All_                      | Pass list `…` menu                          |
| _Open After_, _Open Before_                      | Right-click a pass                          |
| _Reveal in File_                                 | Right-click a pass                          |
| _Save Pass As…_                                  | Right-click a pass; dump document title bar |
| _Diff with Previous_, _Diff Before / After_      | Buttons on a pass; right-click a pass       |
| _Compare Selected_                               | Right-click, with two passes selected       |
| _Select for Compare_, _Compare with Selected_    | Right-click a pass                          |
| _Strip Locations_, _Show Locations_              | Diff title bar                              |

**Navigation views**

| Command                                                             | Where                                   |
| ------------------------------------------------------------------- | --------------------------------------- |
| _Navigate Value_                                                    | MLIR editor right-click; **Ctrl+Alt+N** |
| _Navigation View_                                                   | MLIR editor title bar                   |
| _Open in Graph_                                                     | MLIR editor or view right-click         |
| _Previous Pass_, _Next Pass_                                        | View and graph title bars               |
| _Raw Dump_                                                          | View title bar                          |
| _Collapse IR_, _Show All IR_                                        | View title bar; right-click             |
| _Hide Locations_, _Show Locations_                                  | View title bar; right-click             |
| _Expand Producers_, _Expand This Operand_, _Expand Consumers_       | Right-click; keys                       |
| _Collapse Producers_, _Collapse This Operand_, _Collapse Consumers_ | Right-click; keys                       |
| _Open Region_, _Close Region_                                       | Right-click                             |
| _Focus Here_, _Unfocus_                                             | Right-click                             |
| _Probe / Clear Probe_                                               | Right-click; **Space**                  |
| _Hide_, _Unhide_, _Unhide All_                                      | Right-click                             |
| _Show Hidden Nodes_, _Hide Hidden Nodes_                            | Right-click; graph title bar            |
| _Open in New View_                                                  | Right-click; **Alt+Enter**              |
| _Reset View_                                                        | View title bar; right-click             |
| _Undo_, _Redo_                                                      | View `…` menu; right-click; keys        |
| _Reveal in Source_                                                  | View `…` menu; right-click              |
| _Trace to Focus_, _Next Connection_                                 | Right-click                             |
| _Clear Trace_                                                       | View title bar; right-click             |

Most of these are also in the view's [hovers](navigation-view.md#hovers) and its
[status bar picker](navigation-view.md#status-bar).

**Graphs**

| Command                                       | Where                            |
| --------------------------------------------- | -------------------------------- |
| _View as Graph_                               | View and MLIR editor title bars  |
| _Show Whole Graph_                            | Graph title bar                  |
| _Show Only Producers and Consumers_           | Graph title bar, with a focus    |
| _Save as SVG…_, _Save as PNG…_, _Copy as PNG_ | Graph title bar › _Export Graph_ |

<details><summary>When each one shows</summary>

- Right-click entries show only when they would change something: an expand when there is more
  to show, _Close Region_ on an open region, _Next Connection_ when a trace has another
  candidate, and so on.
- _Open as Dump File_ shows for a file on disk with a dump header that isn't open already.
- _Collapse IR_ shows in the title bar only while the view has a focus.
- _Hide Locations_ and _Strip Locations_ show only when the IR has locations.
- _Compare with Selected_ shows once a pass is marked with _Select for Compare_.
- _Navigate Value_ and _Navigation View_ aren't offered inside a navigation view, and
  _Navigation View_ and _View as Graph_ not in a diff.
- _Undo_ and _Redo_ are greyed out when there is nothing to undo or redo.

</details>

## Keys

| Keys                         | Page                                              |
| ---------------------------- | ------------------------------------------------- |
| Navigation view keys         | [Navigation view › Keys](navigation-view.md#keys) |
| Graph mouse actions and keys | [Graph › Mouse and keys](graph.md#mouse-and-keys) |

To change a key, open _Preferences: Open Keyboard Shortcuts_ and search for `mlirPassLens`.

## Settings

| Setting                                 | Default   | What it does                                                                                  |
| --------------------------------------- | --------- | --------------------------------------------------------------------------------------------- |
| `mlirPassLens.passListGrouping`         | `auto`    | How the pass list is [grouped](pass-list.md#grouping).                                        |
| `mlirPassLens.phaseProfiles`            | `[]`      | Your own [phase profiles](#phase-profiles).                                                   |
| `mlirPassLens.showUnchangedPasses`      | `false`   | Lists [unchanged passes](pass-list.md#unchanged-passes-and-containers).                       |
| `mlirPassLens.diff.stripLocations`      | `true`    | Removes locations from [diffs](pass-list.md#diffs).                                           |
| `mlirPassLens.navigation.openBeside`    | `false`   | Opens navigation views beside the source.                                                     |
| `mlirPassLens.navigation.memoryFlow`    | `true`    | Follows data through [memrefs](follow-a-value.md#memory-flow).                                |
| `mlirPassLens.navigation.hideLocations` | `false`   | [Hides locations](navigation-view.md#collapse-ir-and-hide-locations) in navigation views.     |
| `mlirPassLens.trace.skipTrivialSources` | `true`    | Skips constants and function arguments as [common sources](follow-a-value.md#trace-to-focus). |
| `mlirPassLens.graph.quotedNameOps`      | see below | Ops the graph labels by the name they wrap.                                                   |
| `mlirPassLens.graph.insAndOuts`         | `grouped` | Where `ins` and `outs` lines end on an op in the graph.                                       |

The buttons that turn a setting on or off write it too: _Group By…_, _Show Unchanged Passes_,
_Strip Locations_ and _Hide Locations_. A change to `memoryFlow` applies to views opened
after it.

<details><summary><code>passListGrouping</code> values</summary>

`auto`, `flat`, `scope`, `phase` or `phase-scope`. `auto` is `phase-scope` when a phase profile
applies, and `scope` otherwise.

</details>

<details><summary><code>quotedNameOps</code></summary>

An object from op name to the attribute that holds the wrapped name. With it,
`%1 = torch.operator "onnx.Relu"(%0)` shows as `%1 = "onnx.Relu"`. The default:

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

</details>

<details><summary><code>insAndOuts</code> values</summary>

- `ordered`: the `ins` lines end left of a tick on the op's top edge and the `outs` lines right
  of it, each in operand order.
- `grouped`: the same two groups, each in the order that crosses fewest lines.
- `free`: no tick; the lines end where they cross fewest others.

</details>

## Phase profiles

A phase profile tells the pass list how to split a dump into [phases](pass-list.md#phases).
Add your own with `mlirPassLens.phaseProfiles`. They are tried before the built-in IREE profile,
in order, and the first whose `detect` matches a pass argument in a dump is used for it. A
profile named `IREE` replaces the built-in one.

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
    ]
  }
]
```

| Field             | Required | Meaning                                                              |
| ----------------- | -------- | -------------------------------------------------------------------- |
| `name`            | Yes      | The profile's name, shown above the passes.                          |
| `detect`          | Yes      | A regex. The profile applies when some pass argument matches it.     |
| `phases`          | Yes      | The phase names, in pipeline order.                                  |
| `rules`           | Yes      | A list of `{ "match": regex, "phase": name }`. The first match wins. |
| `lookAhead`       | No       | How many passes to check before moving to a later phase. Default 3.  |
| `restart`         | No       | How to spot a second run of the pipeline in one dump.                |
| `containerPasses` | No       | A regex for passes that run a nested pipeline.                       |
| `nestedPriority`  | No       | Phases that win for nested passes in tree folders.                   |

Regexes are JavaScript regular expressions, so write a backslash as `\\` in JSON. A profile
with a mistake is skipped with the warning `Ignoring phase profile: <error>`. The pass list
regroups as soon as the setting changes.

<details><summary>How the fields work</summary>

- **`rules`:** each `match` is tested against each pass argument; the first rule that matches
  wins, and its `phase` must be in `phases`. A pass no rule matches stays in the current phase.
  A rule for an earlier phase than the current one is ignored, unless it starts a new run.
  Before the first match the phase is `start`.
- **`lookAhead`** (an integer, at least 1): a rule that moves to a later phase takes effect
  only if none of the next `lookAhead` − 1 passes that rules match belong to an earlier phase.
  Otherwise the pass stays where it was, and its tooltip says look-ahead held it back.
- **`restart`** (`{ "earlyUntil", "lateFrom", "confirm" }`, all required): once the current
  phase is `lateFrom` or later, a pass whose rule names `earlyUntil` or an earlier phase starts
  run 2 (then 3 …), if it and the next `confirm` − 1 passes that rules match all do. `confirm`
  is an integer, at least 1.
- **`containerPasses`:** in single files, such a pass is a container only when passes were
  dumped inside it: between its Before and After, just before an After printed alone, or just
  after a Before printed alone. Tree folders find containers from their file numbers.
- **`nestedPriority`** (a list of phases from `phases`): in tree folders, every dump of a
  top-level pass, nested passes too, gets one phase. It is the phase of the first of those
  dumps whose rule names a phase in this list; else that of the top-level pass's own rule; else
  the phase most of the nested dumps' rules name.

A full example:

```json
{
  "name": "Linalg to LLVM",
  "detect": "^one-shot-bufferize$",
  "phases": ["tensor", "bufferization", "loops", "llvm"],
  "rules": [{ "match": "bufferize|buffer-", "phase": "bufferization" }],
  "lookAhead": 3,
  "containerPasses": "^my-pipeline-adaptor$",
  "nestedPriority": ["bufferization"],
  "restart": { "earlyUntil": "tensor", "lateFrom": "loops", "confirm": 2 }
}
```

</details>

<details><summary>Profile errors</summary>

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

</details>

## Theme colours

The extension adds these colours to the theme. Their defaults:

| Colour id                          | Used for                                                      | Dark        | Light       | High contrast | High contrast light |
| ---------------------------------- | ------------------------------------------------------------- | ----------- | ----------- | ------------- | ------------------- |
| `mlirPassLens.phaseIconForeground` | The phase icon in the pass list                               | `#4ec9b0`   | `#16825d`   | `#4ec9b0`     | `#16825d`           |
| `mlirPassLens.focusBackground`     | The focus's line background, and its fill in the graph        | `#3fb95030` | `#1a7f3726` | `#3fb95040`   | `#1a7f3726`         |
| `mlirPassLens.focusForeground`     | The focus badge, outline, scrollbar mark and graph border     | `#3fb950`   | `#1a7f37`   | `#56d364`     | `#1a7f37`           |
| `mlirPassLens.relatedBackground`   | Related ops' line background                                  | `#8080801f` | `#8080801f` | `#80808040`   | `#8080801f`         |
| `mlirPassLens.relatedForeground`   | The related badge, and the region bar of related and dull ops | `#a0a0a0`   | `#6a6a6a`   | `#c8c8c8`     | `#5a5a5a`           |
| `mlirPassLens.groupMark`           | The co-focus bar, scrollbar mark and graph outline            | `#ffffff`   | `#000000`   | `#ffffff`     | `#000000`           |
| `mlirPassLens.modifiedLabel`       | The memory label `← %m as %s at line N`                       | `#dcae80`   | `#85541f`   | `#dcae80`     | `#85541f`           |
| `mlirPassLens.modifiedLine`        | The graph's memory lines, arrowheads and dots                 | `#c4905f`   | `#b07a45`   | `#c4905f`     | `#b07a45`           |
| `mlirPassLens.traceOutline`        | Traced ops in the scrollbar                                   | `#4ec9b0`   | `#16825d`   | `#4ec9b0`     | `#16825d`           |

Override them in your settings. A block named after a theme applies only to that theme:

```json
"workbench.colorCustomizations": {
  "mlirPassLens.focusBackground": "#2ea04340",
  "mlirPassLens.groupMark": "#ffd700",
  "[Default Light Modern]": {
    "mlirPassLens.modifiedLabel": "#a0522d"
  }
}
```

The producer, consumer and loop colours are fixed, as they change with the level, which a
theme colour can't express. These are their badge colours at level 1:

| Role     | Dark      | Light     |
| -------- | --------- | --------- |
| Producer | `#3794ff` | `#0066bf` |
| Consumer | `#ff8c00` | `#b35c00` |
| Loop     | `#a970ff` | `#7a3dd1` |

A graph exported with a _Light_ or _Dark_ background in the other kind of theme uses the
defaults above, not your overrides.

## Syntax colours in the code panel

The graph's [code panel](graph.md#code-panel) colours MLIR as the editor does: with the grammar
of an installed MLIR language extension, such as LLVM's, and the current theme's token colours.
Without such an extension the code isn't coloured.

- `editor.tokenColorCustomizations` applies, with its shorthands, `textMateRules` and blocks
  for one theme.
- A theme whose files can't be read, such as one on the local side of a remote window or a
  `.tmTheme` file, is coloured like VS Code's default theme of the same kind.

## Limits

| What                                  | Limit                                             |
| ------------------------------------- | ------------------------------------------------- |
| Recent dumps                          | 10                                                |
| Graph size                            | Asks before drawing over 1,000 nodes              |
| Graph layout message                  | Over 500 nodes                                    |
| Graph animation                       | Off over 1,000 nodes                              |
| Graph zoom                            | 0.02× to 4×                                       |
| Op name in a graph label              | 24 characters; longer names keep their end        |
| Tag on a graph node                   | 16 characters                                     |
| Op text in a graph node's tooltip     | 600 characters                                    |
| Code panel                            | 400 lines                                         |
| Location in a navigation view's hover | 400 characters                                    |
| Syntax colours in the code panel      | Lines up to 20,000 characters                     |
| Graph export                          | Fails if the graph hasn't drawn within 15 seconds |

## Messages

What the extension may say, and why. Search this page for the words you saw.

**Opening dumps**

| Message                                                                                          | Why                                                                                         |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `No pass dumps found in <path>.`                                                                 | The file holds no dump header and no IR, or the folder no tree folder.                      |
| `Could not read <path>: <error>`                                                                 | The file or folder couldn't be read.                                                        |
| `Only files on disk can be opened as dumps.`                                                     | The editor isn't a file on disk, such as an unsaved editor.                                 |
| `Dumps for different scopes interleave. Run with --mlir-disable-threading for a reliable order.` | The dump was made with threading on. Shown once per dump.                                   |
| `No recent dumps yet.`                                                                           | _Open Recent Dump…_ with an empty list.                                                     |
| `<path> no longer exists; removed it from the recent list.`                                      | A recent dump was deleted or moved.                                                         |
| `// This dump belongs to a source that is no longer loaded.`                                     | In a dump document: its dump was closed, or changed on disk before a window reload.         |
| `// The operation was not found in this dump.`                                                   | In a dump document: the op was to be cut out of a dump of an op around it, and isn't there. |
| `Saved <path>.`                                                                                  | After _Save Pass As…_. It offers to open the file.                                          |

**Pass list and diffs**

| Message                                                                  | Why                                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `Select a pass in the pass list first.`                                  | A pass command from the Command Palette, with no pass selected. |
| `Select exactly two passes to compare.`                                  | _Compare Selected_ without two passes selected.                 |
| `No earlier dump of <scope> to compare with.`                            | _Diff with Previous_ on the first pass of an op.                |
| `No earlier dump of <scope> to compare with: <pass> doesn't contain it.` | The op around it doesn't hold the op.                           |
| `Ignoring phase profile: <error>`                                        | A [phase profile](#phase-profiles) has a mistake.               |

**Navigation views**

| Message                                                               | Why                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `Put the cursor on an SSA value or an op line first.`                 | _Navigate Value_ or _Open in Graph_ with the cursor on no value and no op.           |
| `Put the cursor on an SSA value or an op first.`                      | _Open in Graph_ in a view, with the cursor on no value and no op.                    |
| `The focus of a navigation view no longer exists in its source.`      | An edit removed the focus. _Close_ closes the view; _Pick new focus_ opens the file. |
| `No connection to the focus.`                                         | _Trace to Focus_ found no path, common source or meeting point.                      |
| `Navigation view update failed: …`                                    | A change to the view failed. The view keeps working.                                 |
| `// This navigation view is closed, or its dump is no longer loaded.` | In a view after a window reload, when its dump is gone.                              |

**Stepping through passes**

| Message                                                              | Why                                                                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `No later pass changed this IR.`, `No earlier pass changed this IR.` | There is no pass that way that changed the op.                                      |
| `<pass> has no op matching <focus>.`                                 | No op has the focus's location or name. _Open Without Focus_ opens the pass anyway. |
| `Focus followed from <pass> by location`                             | Status bar: one op at the same location.                                            |
| `Focus followed from <pass> by fused location`                       | Status bar: one op at a location fused with the focus's.                            |
| `Focus followed from <pass> by op name and position`                 | Status bar: no location to go by, so matched by name and place.                     |
| `Focus followed from <pass>: 3 ops at this location`                 | Status bar: a [co-focus](follow-a-value.md#co-focus) of all three ops there.        |
| `Focus followed from <pass>: 2 of 4 ops at this location`            | Status bar: a co-focus of two; the pass left the other two alone.                   |
| `Focus followed from <pass>: 3 of 4 ops at this fused location`      | Status bar: the same, for a fused location.                                         |

**Graph**

| Message                                                                   | Why                                                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `This graph has N nodes, more than 1,000. …`                              | A [large graph](graph.md#large-graphs). _Draw anyway_ or _Show Only Focus_.                 |
| `Laying out N nodes…`                                                     | A graph of over 500 nodes is being laid out.                                                |
| `Graph layout failed: …`                                                  | The layout failed.                                                                          |
| `Graph copied as PNG`                                                     | _Copy as PNG_ worked.                                                                       |
| `Save as SVG failed: …`, `Save as PNG failed: …`, `Copy as PNG failed: …` | An export failed, for example `the graph has not been drawn.` while the size warning shows. |

## Known issues

There are no known open bugs. Report a bug, or ask for a feature, in
[Issues](https://github.com/omernazir-10xe/mlir-pass-lens/issues).
