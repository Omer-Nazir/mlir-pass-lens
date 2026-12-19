# Navigation view

A navigation view is a read-only editor tab that holds a whole dump, or a whole MLIR file. It
marks the ops around one value, the focus, and can fold the rest away. What the marks mean is
in [Follow a value](follow-a-value.md); this page says how to open and use the view.

[User guide](../user-guide.md) › Navigation view

## Contents

- [Open a view](#open-a-view)
- [Collapse IR and hide locations](#collapse-ir-and-hide-locations)
- [Hovers](#hovers)
- [Right-click menu](#right-click-menu)
- [Status bar](#status-bar)
- [Title bar](#title-bar)
- [Keys](#keys)
- [Legend](#legend)

## Open a view

Open a view from any MLIR editor: a `.mlir` file, a pass opened from the pass list, or a dump
file. In a dump file, the view shows the pass the cursor is in.

To open a view on a value:

- **_Navigate Value_**: put the cursor on the value and press **Ctrl+Alt+N** (**Cmd+Alt+N** on
  macOS), or right-click it and choose _MLIR Pass Lens_ › _Navigate Value_. The view opens in a
  new tab.
- **_Open in Graph_**: right-click the value and choose _MLIR Pass Lens_ › _Open in Graph_. This
  opens the view and its [graph](graph.md) together.

To open the whole file with no focus:

- **![Navigation View](../images/icons/navigation-view.svg) _Navigation View_** in the editor's
  title bar. The view takes the editor's place, with the cursor where it was.
- **![View as Graph](../images/icons/type-hierarchy.svg) _View as Graph_** in the editor's title
  bar. This opens the view and its graph.

In a view, _Open in New View_ (**Alt+Enter**) opens another view on the value under the cursor
([Focus, unfocus and reset](follow-a-value.md#focus-unfocus-and-reset)).

The view opens with all the IR shown. Click
![Collapse IR](../images/icons/collapse-all.svg) _Collapse IR_ to fold away what the view
doesn't mark ([Collapse IR](#collapse-ir-and-hide-locations)).

The tab is named after the focus and the pass, such as
`%17 · iree-dispatch-creation-form-dispatch-regions.mlir`, or `Navigation · …` without a
focus.

<details><summary>Details</summary>

- With the setting [`mlirPassLens.navigation.openBeside`](reference.md#settings) on, views open
  in the editor group beside the source.
- _Navigation View_ doesn't replace an editor with unsaved changes.
- The view's first line is `// Navigation view`, then the whole dump. Only its folds and marks
  change.
- Open views come back after a window reload with their focus, expansions, hidden, pinned and
  tagged ops, open regions, trace, and collapsed IR. A probe, _Show Hidden Nodes_ and the undo
  history don't.
- A view on a file you edit follows the edits and keeps its state. If an edit removes the
  focus, the view keeps its last state, stops following the file and says so.

</details>

## Collapse IR and hide locations

**![Collapse IR](../images/icons/collapse-all.svg) _Collapse IR_** folds every run of lines the
view doesn't show under the line above it. That line ends in `⋯ N lines`. Unfold a gap by hand
to read it; it stays open until the next _Collapse IR_.
![Show All IR](../images/icons/expand-all.svg) _Show All IR_ unfolds every gap.

**![Hide Locations](../images/icons/location.svg) _Hide Locations_** hides every `loc(...)` and
folds the `#loc` lines, so long locations don't push the IR off screen. An op's hover then shows
its location. _Show Locations_ shows them again. It applies to every navigation view
([`mlirPassLens.navigation.hideLocations`](reference.md#settings)).

Both are in the view's title bar, the right-click menu and the status bar's picker.

<details><summary>Details</summary>

- In the title bar, _Collapse IR_ shows only while the view has a focus.
- A run at the top of the dump folds under the first line, `// Navigation view`.
- A shown region op whose body shows nothing folds its whole body as one gap.
- Hidden locations are only hidden from view: copy and search still see them, and stepping
  between passes still matches ops by them.

</details>

## Hovers

Hover a name in the view for what applies to it. Links in a hover act on the hovered node.

**A result of a shown op** shows:

- `Reached:` and the path from the focus to it, such as `Reached: %5 ← %4 ← here`
  (see the steps below);
- on a [loop op](follow-a-value.md#roles-levels-and-badges), both its levels:
  `↻ On a loop through the focus: producer at level 2, consumer at level 1`;
- with [memory flow](follow-a-value.md#memory-flow), the memrefs it reads and writes, and
  which ops write or read them;
- with locations hidden, its location;
- on a [traced](follow-a-value.md#trace-to-focus) op, the trace breadcrumb with _Next
  Connection_ and _Clear Trace_;
- action links.

The action links are:

| Link                          | Does                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| `▲ Expand`, `▼ Expand`        | [Expand](follow-a-value.md#expand-and-collapse) producers or consumers.  |
| `▲ Collapse`, `▼ Collapse`    | Collapse them.                                                           |
| `Focus`                       | [Focus Here](follow-a-value.md#focus-unfocus-and-reset).                 |
| `Trace`                       | [Trace to Focus](follow-a-value.md#trace-to-focus).                      |
| `Graph`                       | [Open in Graph](#open-a-view). Shown instead of `Trace` with no focus.   |
| `Hide`                        | [Hide](follow-a-value.md#hide-and-unhide) the node.                      |
| `Probe`, `Clear Probe`        | [Probe](follow-a-value.md#probe) the node, or clear the probe.           |
| `Open region`, `Close region` | [Open or close](follow-a-value.md#regions) a region op's body.           |
| `▲ Levels`, `▼ Levels`        | On the focus: how [far](follow-a-value.md#expand-and-collapse) each way. |

Each link shows only when it applies. The focus has `Graph` instead of `Focus`, `Trace` and
`Hide`.

![The hover on a producer's result: the Reached path and the action links](../images/guide/12-hover.png)

**Other hovers:**

- **An operand** shows its type and the op that produced it, with `(hidden)` when the view
  doesn't show that op. On a memref, it names the op that last modified it. It offers
  `Expand This Operand` when that applies.
- **A region argument bound to `ins` or `outs`** shows `Stands for %3`, its type and producer,
  and `Go to Definition`.
- **A value the view doesn't show** offers `Focus`, `Trace` (or `Graph`) and `Probe`.
- **A captured use** (`↳`) says which op captures the value, and offers `Go to owner`.
- **An op's name** on a shown region op offers `Open region` or `Close region`.
- **A hidden node** drawn by _Show Hidden Nodes_ offers `Unhide`.

The steps of a `Reached:` path start at the focus:

| Step                | Meaning                                                               |
| ------------------- | --------------------------------------------------------------------- |
| `←`                 | To a producer.                                                        |
| `→`                 | To a consumer.                                                        |
| `⊞`                 | Into the body of an open region.                                      |
| `⋯ not connected ⋯` | Shown some other way, with no data-flow path from the focus.          |
| `⋯ pinned ⋯`        | Shown because it is [pinned](follow-a-value.md#pin).                  |
| `⋯ same location ⋯` | Shown because it is in the [co-focus](follow-a-value.md#co-focus).    |
| `⋯ trace ⋯`         | Shown because it is on the [trace](follow-a-value.md#trace-to-focus). |

<details><summary>Details</summary>

- The focus has no `Reached:` line.
- "Not connected" ops were shown by an earlier focus or by the whole graph.
- Memory lines in a hover name up to three ops, then `and N more`. A change made in a loop's
  previous iteration says `in the iteration before`.
- A hidden location in a hover is cut at 400 characters.
- A block argument with no `ins` or `outs` binding, such as a function's arguments or
  `iter_args`, has no hover. Use the right-click menu on it.

</details>

## Right-click menu

Right-click in a view and choose _MLIR Pass Lens_ for the actions on the op or value under the
cursor. Each entry shows only when it applies. The
[commands table](reference.md#commands) says when each one shows.

![The MLIR Pass Lens submenu in a navigation view](../images/guide/18-context-menu.png)

- Expand and collapse, open and close a region
  ([Expand and collapse](follow-a-value.md#expand-and-collapse),
  [Regions](follow-a-value.md#regions))
- _Focus Here_, _Unfocus_, _Open in New View_, _Reset View_
  ([Focus, unfocus and reset](follow-a-value.md#focus-unfocus-and-reset))
- _Probe / Clear Probe_, _Trace to Focus_, _Next Connection_, _Clear Trace_
  ([Probe](follow-a-value.md#probe), [Trace](follow-a-value.md#trace-to-focus))
- _Hide_, _Unhide_, _Unhide All_, _Show Hidden Nodes_
  ([Hide and unhide](follow-a-value.md#hide-and-unhide))
- _Open in Graph_ ([Open a view](#open-a-view))
- _Collapse IR_, _Hide Locations_ ([Collapse IR](#collapse-ir-and-hide-locations))
- _Undo_, _Redo_ ([Undo and redo](follow-a-value.md#undo-and-redo))
- _Reveal in Source_: opens the file the view was made from, at the cursor's line.

## Status bar

While a view with a focus is active, the status bar shows `◆` and the focus's op, such as
`◆ linalg.matmul`. Click it for a picker of the view's actions: undo and redo, _Unfocus_,
_Reset View_, _Collapse IR_, _Hide Locations_, _Show Hidden Nodes_, _Unhide All_, _Clear
Trace_ and _Reveal in Source_, each when it applies.

After a [step to another pass](follow-a-value.md#step-through-passes), the status bar says for a
few seconds how the focus was found.

## Title bar

- ![Previous Pass](../images/icons/arrow-left.svg) _Previous Pass_ and
  ![Next Pass](../images/icons/arrow-right.svg) _Next Pass_
  ([Step through passes](follow-a-value.md#step-through-passes))
- ![View as Graph](../images/icons/type-hierarchy.svg) _View as Graph_: opens the view's
  [graph](graph.md) beside it
- ![Raw Dump](../images/icons/file-code.svg) _Raw Dump_: puts the file the view was made from in
  its place, at the same line
- ![Collapse IR](../images/icons/collapse-all.svg) _Collapse IR_ or
  ![Show All IR](../images/icons/expand-all.svg) _Show All IR_, and
  ![Hide Locations](../images/icons/location.svg) _Hide Locations_ or
  ![Show Locations](../images/icons/eye-closed.svg) _Show Locations_
  ([Collapse IR](#collapse-ir-and-hide-locations))
- ![Reset View](../images/icons/discard.svg) _Reset View_
  ([Focus, unfocus and reset](follow-a-value.md#focus-unfocus-and-reset))
- ![Clear Trace](../images/icons/clear-all.svg) _Clear Trace_, while there is a
  [trace](follow-a-value.md#trace-to-focus)
- The `…` menu: _Undo_, _Redo_ and _Reveal in Source_

## Keys

These keys work while a navigation view has the keyboard. To change them, open _Preferences:
Open Keyboard Shortcuts_ and search for `mlirPassLens`.

| Key                                   | macOS           | Does                                                       |
| ------------------------------------- | --------------- | ---------------------------------------------------------- |
| **Ctrl+Alt+N**                        | **Cmd+Alt+N**   | _Navigate Value_, in any MLIR editor but a view            |
| **Alt+Up** / **Alt+Down**             |                 | Expand producers / consumers; on an operand, only that one |
| **Alt+Shift+Up** / **Alt+Shift+Down** |                 | Collapse producers / consumers                             |
| **Enter**                             |                 | _Focus Here_                                               |
| **Space**                             |                 | _Probe_, or clear the probe                                |
| **Alt+Enter**                         |                 | _Open in New View_, while the find box is closed           |
| **F12**, **Ctrl+click**               | **Cmd+click**   | Go to the definition, showing it if it is hidden           |
| **Ctrl+Z**                            | **Cmd+Z**       | Undo                                                       |
| **Ctrl+Y**, **Ctrl+Shift+Z**          | **Cmd+Shift+Z** | Redo                                                       |

The graph's mouse actions and keys are in [Graph](graph.md#mouse-and-keys).

## Legend

What the badges and colours mean is in
[Roles, levels and badges](follow-a-value.md#roles-levels-and-badges). This is how the view
draws them.

![A navigation view: the focus, producers and consumers at two levels, a loop op, related lines, a region bar, a captured use, a closed gap and the scrollbar marks](../images/guide/10-navigation-view.png)

**Lines**

- **Badge before the line:** the op's role and level, in its colour. Click a solid or hollow
  badge to expand or collapse that way.
- **Coloured background:** the line of an op with a role, paler at higher levels. Plain and
  dull ops have none.
- **Grey badge, no background:** a dull op, outside what the colours are about now.
- **Green outline:** the focus, while another node is probed.
- **Bar on the left:** the body of a shown region op, in that op's colour.
- **`↳` and an underlined name:** a [captured](follow-a-value.md#regions) use.
- **White (or black) bar after the badge:** an op of the
  [co-focus](follow-a-value.md#co-focus).
- **Faint text:** the lines around what is shown, such as the headers and closing braces of
  the ops it is in.
- **Fainter text:** lines off a [trace](follow-a-value.md#trace-to-focus), or hidden nodes
  that _Show Hidden Nodes_ draws.
- **Brief flash:** lines an expansion just brought into view.

**Text after the IR**

- **`%in: f32 ← %3`:** a region argument that stands for an `ins(…)` operand, here `%3`.
  **Ctrl+click** it (**Cmd+click** on macOS) to go there. An `outs(…)` operand adds `(out)`.
- **`← %m as %s at line 12`**, in tan: the op uses memref `%m`, which the op at line 12 last
  modified under the name `%s` ([memory flow](follow-a-value.md#memory-flow)).
- **`⋯ 42 lines`:** a folded gap of 42 lines under this line.
- **Grey `▲1 %arg` after a symbol or block label:** the badges of the block arguments
  declared there.

![A memory label at the end of a line, and argument hints](../images/guide/15-memory-label.png)

**Scrollbar**

- **Centre:** the focus, producers, consumers and loop ops, in their colours.
- **Left, teal:** the ops of a trace.
- **Right, white (or black):** the ops of the co-focus.

<details><summary>Details</summary>

- An op's badge is on its first line. Every line has a slot for a badge, so the IR lines up.
- A line that declares block arguments carries the badge of the argument nearest the focus.
  When it is also the first line of a shown op, such as `func.func @f(%a: f32)`, it carries
  the op's badge, and the arguments' badges follow the symbol in grey.
- The argument badge of a node the view doesn't show, and a chain's end, can't be clicked.
- When region ops nest, the bar on the left is the innermost op's colour; grey when that op
  is dull.
- The faint context lines show only while the view has a focus and no trace.
- A region argument whose binding is written out, such as `iter_args(%acc = %init)`, gets no
  `←` hint.
- A memory label names up to three memrefs, then `and N more`. A change in the loop's previous
  iteration gets none.
- While a node is probed, the focus is marked green in the scrollbar too. Related ops have no
  scrollbar mark.
- The tan, teal and white colours are theme colours
  ([theme colours](reference.md#theme-colours)).

</details>
