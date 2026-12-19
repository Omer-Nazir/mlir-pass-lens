# Pass list and diffs

The pass list shows every pass in an open dump. Use it to find a pass, read its IR, and see
what it changed.

[User guide](../user-guide.md) › Pass list and diffs

## Contents

- [Filter](#filter)
- [Grouping](#grouping)
- [Phases](#phases)
- [Rows and tooltips](#rows-and-tooltips)
- [Unchanged passes and containers](#unchanged-passes-and-containers)
- [Open a pass](#open-a-pass)
- [Diffs](#diffs)
- [Title bar](#title-bar)
- [Legend: pass list icons](#legend-pass-list-icons)

## Filter

Click ![Filter](../images/icons/search.svg) _Filter_ in the pass list's title bar and type.
The list follows as you type.

- Every word must match, ignoring case, somewhere in a pass's argument, class name or scope:
  `flow dispatch` finds `iree-flow-outline-dispatch-regions`.
- Passes that don't match are left out, and every group opens so the matches show.
- ![Clear Filter](../images/icons/clear-all.svg) _Clear Filter_ brings back the list and its
  groups as you had them.

Opening the first dump, or closing the last one, clears the filter.

## Grouping

Choose ![Group By](../images/icons/list-tree.svg) _Group By…_ in the pass list's `…` menu:

| Choice                 | The list                                               |
| ---------------------- | ------------------------------------------------------ |
| Flat                   | Every pass in the order it ran.                        |
| By scope, in run order | In run order, with passes on nested ops grouped by op. |
| By phase               | A group for each [phase](#phases), in order.           |
| By phase, then scope   | Phase groups, each grouped by scope inside.            |

The phase choices show only when a phase profile applies to an open dump. By default the
list is grouped by phase, then scope, when a profile applies, and by scope otherwise.
_Group By…_ writes the setting [`mlirPassLens.passListGrouping`](reference.md#settings).

![The Group By picker](../images/guide/07-group-by.png)

<details><summary>Details</summary>

- By scope: passes on nested ops that ran between two passes on the op above are grouped by
  op. When there are several such ops, they are grouped under a run, labelled by the kinds of
  op it covers, such as `util.initializer, util.func`. A nested pipeline reads as it ran.
- A dump with no phase profile is listed flat under a phase choice.

</details>

## Phases

A phase profile splits a dump into the phases of a compiler pipeline. The built-in profile is
for IREE. It applies when a pass argument starts with `iree-`, and has these phases, in
order:

`input` · `abi` · `preprocessing` · `global-optimization` · `dispatch-creation` · `flow` ·
`stream` · `executable-sources` · `executable-configurations` · `executable-targets` · `hal` ·
`vm`

Rules match pass arguments to phases. A pass that no rule matches, such as `canonicalize`,
stays in the phase of the passes before it. Passes before the first match are in a phase
called `start`. A pass's tooltip says why it is in its phase.

To add profiles for other pipelines, or replace the IREE one, use the setting
[`mlirPassLens.phaseProfiles`](reference.md#phase-profiles).

<details><summary>Details</summary>

- Phases only move forward. A dump of several compiles starts a new run when it goes back to
  the start of the pipeline; its groups then read `Run 2 › input` and so on.
- The reason in a pass's tooltip is one of:
  - ``rule `^iree-stream-` ``: a rule matched the pass;
  - `inherited`: no rule matched, so the pass is in the phase of the passes before it;
  - ``inherited; rule `^iree-stream-` matched stream, but look-ahead held it back``: a rule
    for a later phase matched, but the passes after it still belong to an earlier phase.

</details>

## Rows and tooltips

- A pass is labelled by its argument (`cse`), or by its class name when the header has no
  argument. Beside it is its scope, such as `util.func @mlp`, unless it ran on the top-level
  op or its group already names the scope.
- A group's description counts what is in it, such as `3 ops · 42 passes · 17 hidden`.
- A line above the passes names the phase profile in use, the filter, and how many unchanged
  passes are hidden.

Hover a pass for its class name, its number (`Pass 12 of 340`), its options, scope, file and
phase. It also says when the pass is a container, unchanged or failed. In a tree folder it
gives the number path, such as `102_137`.

![A pass tooltip with its phase and the reason for it](../images/guide/05-pass-tooltip.png)

## Unchanged passes and containers

Some passes add nothing to read, so the list hides them:

- An **unchanged** pass left the IR as it found it. Locations and trailing whitespace don't
  count as changes.
- A **container** runs other passes, such as IREE's `iree-op-pipeline-adaptor`. Its dump only
  repeats what its nested passes changed.

Click ![Show Unchanged Passes](../images/icons/eye.svg) _Show Unchanged Passes_ in the title
bar to list them, drawn grey ([legend](#legend-pass-list-icons)).
![Hide Unchanged Passes](../images/icons/eye-closed.svg) _Hide Unchanged Passes_ hides them
again. Both write [`mlirPassLens.showUnchangedPasses`](reference.md#settings).

<details><summary>Details</summary>

How a pass is found unchanged depends on what the dump has:

- A Before and an After: the After equals the Before.
- Only an After: it equals the previous After on the same op.
- Only a Before, with After dumps for other passes: with `--mlir-print-ir-after-change`, a pass
  that printed no After changed nothing.

How a pass is found to be a container:

- In a tree folder: other files' numbers start with its number.
- In a single file: the phase profile names it (`containerPasses`), and its nested passes were
  dumped too.

</details>

## Open a pass

Click a pass to open its After, or its Before when it has no After, as a
[dump document](open.md#dump-documents). Its right-click menu also has _Open After_ and, for a
pass with both, _Open Before_.

## Diffs

See what a pass changed. Diffs open in VS Code's diff editor, the earlier IR on the left.

- **![Diff with Previous](../images/icons/diff.svg) _Diff with Previous_**, a button on every
  pass, compares the pass with the previous one on the same op.
- **![Diff Before / After](../images/icons/diff-multiple.svg) _Diff Before / After_**, a button
  on a pass with both, compares its Before with its After.
- **_Compare Selected_**: select two passes with **Ctrl+click** or **Shift+click**
  (**Cmd+click** on macOS), then right-click.
- **_Select for Compare_**, then **_Compare with Selected_** on another pass, in the
  right-click menu. This works across two open dumps too.

The diff's title names both sides, such as `canonicalize ↔ cse (util.func @mlp)`.

![Diff with Previous: the matmuls move into dispatch regions](../images/diff.png)

Click ![Strip Locations](../images/icons/location.svg) _Strip Locations_ in the diff's title
bar to remove every `loc(...)` and `#loc` line from both sides, so renumbered locations don't
show as changes. _Show Locations_ puts them back. Stripping is on by default, for every diff
the extension opens ([`mlirPassLens.diff.stripLocations`](reference.md#settings)).

<details><summary>Details</summary>

- When there is no earlier After on the same op, as for the first pass on a function in a
  single file, _Diff with Previous_ takes the last After of an op around it, such as the
  module, and cuts the op out of it.
- The mark _Select for Compare_ sets is forgotten when its dump is closed or reloaded.
- When comparing two dumps, each side of the title names its dump:
  `o2/ir: cse ↔ o3/ir: cse (util.func @mlp)`.
- The _Strip Locations_ button shows only when a side has locations.

</details>

## Title bar

The pass list's title bar, with a dump open:

- ![Filter](../images/icons/search.svg) _Filter_, and
  ![Clear Filter](../images/icons/clear-all.svg) _Clear Filter_ while filtering
- ![Show Unchanged Passes](../images/icons/eye.svg) _Show Unchanged Passes_ or
  ![Hide Unchanged Passes](../images/icons/eye-closed.svg) _Hide Unchanged Passes_
- ![Reload](../images/icons/refresh.svg) _Reload_ and
  ![Close Dump](../images/icons/close.svg) _Close Dump_, with one dump open
  ([Reload and close](open.md#reload-and-close))
- The `…` menu: _Open Dump File…_, _Open Dump Folder…_, _Open Recent Dump…_, _Group By…_ and
  ![Collapse All](../images/icons/collapse-all.svg) _Collapse All_

## Legend: pass list icons

Grey text on a row means it shows only because _Show Unchanged Passes_ is on.

| Icon                                                                        | Row                                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| <img src="../images/guide/icons/extensions.png" width="20" alt=""> teal     | A phase.                                                                |
| <img src="../images/guide/icons/layers.png" width="20" alt=""> blue         | A run: passes on several ops, between two passes on the op above.       |
| <img src="../images/guide/icons/symbol-method.png" width="20" alt="">       | An op that holds code, such as `func.func`.                             |
| <img src="../images/guide/icons/symbol-class.png" width="20" alt="">        | Any other op, such as `hal.executable`.                                 |
| <img src="../images/guide/icons/circle-small-filled.png" width="20" alt=""> | A pass on a nested op.                                                  |
| <img src="../images/guide/icons/list-tree.png" width="20" alt="">           | A pass on the top-level op, or with no scope: it saw the whole program. |
| <img src="../images/guide/icons/file-code.png" width="20" alt="">           | The input: IR before the first header.                                  |
| <img src="../images/guide/icons/package.png" width="20" alt="">             | A [container](#unchanged-passes-and-containers).                        |
| <img src="../images/guide/icons/error.png" width="20" alt=""> red           | A failed pass.                                                          |
| <img src="../images/guide/icons/circle-small.png" width="20" alt="">        | An [unchanged](#unchanged-passes-and-containers) pass.                  |
| <img src="../images/guide/icons/output.png" width="20" alt="">              | The **Log** row: text in the file that isn't IR.                        |
| <img src="../images/guide/icons/file.png" width="16" alt="">                | A dump's header row ([Several dumps](open.md#several-dumps)).           |

![The pass list grouped by phase then scope, filtered, with a hollow unchanged pass](../images/guide/04-pass-list.png)

<details><summary>Details</summary>

- An op "holds code" when its name after the dialect ends in `func`, or is `function` or
  `initializer`.
- An unchanged pass on the top-level op keeps the top-level icon.
- The phase icon's colour is the theme colour `mlirPassLens.phaseIconForeground`
  ([theme colours](reference.md#theme-colours)). The op icons use the theme's method and
  class colours.

</details>
