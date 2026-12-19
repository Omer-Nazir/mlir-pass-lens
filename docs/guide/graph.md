# Graph

The graph draws a navigation view as boxes and lines: producers above, consumers below. It
shows what its view shows, and what you do in the graph changes the view. What the colours
and badges mean is in [Follow a value](follow-a-value.md).

[User guide](../user-guide.md) › Graph

## Contents

- [Open a graph](#open-a-graph)
- [Mouse and keys](#mouse-and-keys)
- [Right-click menus](#right-click-menus)
- [Node tooltip](#node-tooltip)
- [Pick a line](#pick-a-line)
- [Code panel](#code-panel)
- [Title bar and export](#title-bar-and-export)
- [Large graphs](#large-graphs)
- [Legend](#legend)

## Open a graph

- In a navigation view, click ![View as Graph](../images/icons/type-hierarchy.svg) _View as
  Graph_ in the title bar.
- In any MLIR editor, click _View as Graph_ in the title bar, or right-click a value and choose
  _MLIR Pass Lens_ › _Open in Graph_. Both open a navigation view and its graph
  ([Open a view](navigation-view.md#open-a-view)).
- In a navigation view, the hover's `Graph` link and _Open in Graph_ in the right-click menu
  focus that value and show the graph.

A graph without a focus draws all of the IR: each function's ops, with their regions closed.

![A graph with its parts: the focus, producers, consumers and loop ops in their colours, an open scf.for box, a closed region op, a pinned and a tagged node, and different kinds of line](../images/guide/19-graph-legend.png)

<details><summary>Details</summary>

- A view has one graph. _View as Graph_ again brings it to the front.
- The graph opens beside the view when the view has a focus, and as a tab of its own when it
  has none or is new.
- From a plain editor, _View as Graph_ opens the navigation view in the editor's place. The
  editor's tab closes unless it has unsaved changes.
- The graph's tab is named `Graph · ` and the view's name.
- _Previous Pass_ and _Next Pass_ take the graph along, in the same tab.
- The graph closes when its view closes. Closing the graph leaves the view open.
- After a window reload, an open graph comes back with its view.

</details>

## Mouse and keys

| Do this                | To                                                                           |
| ---------------------- | ---------------------------------------------------------------------------- |
| Click a node           | Show its code: in the navigation view, or in the [code panel](#code-panel).  |
| Double-click a node    | [Probe](follow-a-value.md#probe) it. Again to clear.                         |
| Middle-click a node    | Make it the focus ([Focus Here](follow-a-value.md#focus-unfocus-and-reset)). |
| Click ▲ or ▼ on a node | [Expand or collapse](follow-a-value.md#expand-and-collapse) that way.        |
| Click ▸ or ▾           | Open or close the [region](follow-a-value.md#regions).                       |
| Double-click a line    | [Pick](#pick-a-line) it, or let it go.                                       |
| **Ctrl+click** a node  | Mark it, or unmark it. **Cmd+click** on macOS.                               |
| Right-click            | Open a [menu](#right-click-menus).                                           |
| Click empty space      | Clear the marks, the probe and the trace.                                    |
| Drag                   | Pan.                                                                         |
| Scroll                 | Zoom around the pointer.                                                     |
| **Escape**             | Let go of picked lines, or close a menu.                                     |
| **Ctrl+Z**, **Ctrl+Y** | Undo and redo (**Cmd+Z**, **Cmd+Shift+Z** on macOS).                         |

Mark several nodes with **Ctrl+click** to hide, pin or unpin them in one step: right-click
one of them.

<details><summary>Details</summary>

- Clicking a node changes no colours, and clears the marks.
- Clicking empty space while lines are picked only lets go of them. Inside the probed op's own
  open box, it clears only the marks, so you can look around in it.
- Middle-click does nothing on the focus or a hidden node.
- On macOS, **Ctrl+click** opens the menu.
- **Ctrl+Shift+Z** also redoes. Undo and redo act on the view's history
  ([Undo and redo](follow-a-value.md#undo-and-redo)). After a change made in the graph, the
  graph keeps the keyboard.
- Zoom goes from 0.02× to 4×.
- A new graph is fitted to the window, never larger than 1:1. If that would make it smaller
  than 0.1×, it shows the focus in the middle at 1:1 instead. When the graph is drawn again,
  the focus stays where it was on screen; a new focus is moved to the middle.
- When the graph is drawn again, nodes glide to their new places and new ones fade in, except
  in very large graphs or when the system asks for reduced motion.

</details>

## Right-click menus

Right-click a node:

| Item                                                      | Shows                           |
| --------------------------------------------------------- | ------------------------------- |
| _▲ Levels_, _▼ Levels_                                    | On the focus                    |
| _Focus Here_                                              | On any node but the focus       |
| _Show Only This Node_                                     | Always                          |
| _Trace to Focus_                                          | On any node but the focus       |
| _Hide_                                                    | On any node but the focus       |
| _Pin_ or _Unpin_                                          | Always                          |
| _Add Tag…_, _Edit Tags…_                                  | Always; _Edit_ on a tagged node |
| _Clear Trace_                                             | On a traced node                |
| _Open Region_ or _Close Region_                           | On a region op                  |
| _Expand Sub-Regions_, _Collapse Sub-Regions_, _All_ forms | On an op with region ops inside |
| _Unfocus_                                                 | On the focus                    |

Right-click empty space:

| Item                                                              | Shows                                  |
| ----------------------------------------------------------------- | -------------------------------------- |
| The sub-region items                                              | Inside an open box, for that op        |
| _Expand Regions_, _Collapse Regions_, _All_ forms                 | Outside every box, for the whole graph |
| _Show Whole Graph_                                                | Always                                 |
| _Show Only Focus_, _Show Only Producers and Consumers_, _Unfocus_ | With a focus                           |
| _Unpin All_                                                       | With a pinned node                     |
| _Show Hidden Nodes_, _Unhide All_                                 | With hidden nodes                      |
| _Center on Focus_                                                 | With a focus                           |
| _Center on Graph_                                                 | Always                                 |

What each item does is on [Follow a value](follow-a-value.md). _Center on Focus_ moves the
focus to the middle and keeps the zoom; _Center on Graph_ fits the whole graph in the window.

![The menu of a node and the menu of empty space](../images/guide/25-graph-menus.png)

<details><summary>Details</summary>

- A hidden node drawn by _Show Hidden Nodes_ has only _Unhide_.
- Right-click one of several marked nodes for _Hide N Nodes_, _Pin N Nodes_ and _Unpin N
  Nodes_. The focus is never hidden. One undo takes it back.
- Each item shows only when it would change something.
- A graph too large to fit goes to its top at 1:1 with _Center on Graph_.

</details>

## Node tooltip

Hover a node for its tooltip. It has, when they apply:

- its badge and what it means, as close shades are hard to tell apart, such as
  `▲2  Producer, 2 steps before the focus`;
- `Co-focus`, `Pinned`, and its tags in full;
- the op as written, without locations, or for an argument, whose argument it is;
- `ins:` and `outs:`, on an op that has them;
- each value with its type.

A way arrow's tooltip says what a click does. A loop's `start`, `step` or `end` shows the value
it is set to, such as `step = %c1`.

![A probed node in the graph with its direct producers and consumers coloured, the focus keeping its green border, and the node's tooltip](../images/guide/24-graph-probe.png)

## Pick a line

Double-click a line to see what it links. The line turns blue, the nodes at its ends keep their
colours, and everything else fades. Double-click more lines to pick them too.

While the pointer is on a picked line, a box beside it names what the line links, so you can
read it when the ends are off screen:

```text
%r:2 = scf.for
  ↓ %r#0
%out = arith.addf
```

The first row is the producer, then `↓` and the value, then each consumer. Click empty space or
press **Escape** to let go.

![Two picked lines in blue with everything else faded, and the box naming the producer, the value and its consumers](../images/guide/23-picked-lines.png)

<details><summary>Details</summary>

- On a line that branches, the part before a dot picks every branch, and a branch picks itself
  and the part back to its producer.
- Double-click a picked line to let go of it alone.
- On a memory line, the value row is the line's hover text.
- A note in italics follows a row where the op alone doesn't say enough: `argument of <op>`,
  `argument of <op>, next iteration`, `as its start` (or `step`, `end`), `result of <op>`,
  `used in its region`, `out of its region` or `past its region`.
- On a part two picked lines share, the box is for the one picked first.
- Lines are let go when the graph is drawn again. The focus, probe and trace stay.

</details>

## Code panel

When the navigation view isn't visible, a click on a node shows its code in a panel at the
bottom of the graph. The code is the op as written, with its regions, without locations. The
definitions of the aliases it uses, such as `#map = affine_map<…>`, follow under a dashed rule.

_Wrap_ in the panel's header wraps long lines; × closes the panel.

![The code panel under the graph, with the Wrap button, hints on region arguments, and alias definitions under a dashed rule](../images/guide/26-code-panel.png)

<details><summary>Details</summary>

- The panel takes up to 40% of the graph's height, and stops after 400 lines.
- _Wrap_ is remembered, also over a window reload.
- Region arguments get the navigation view's hints, such as `%in: f32 ← %3`, unless
  `editor.inlayHints.enabled` is off. Copied code has no hints.
- The code is coloured as the editor colours MLIR, when an MLIR language extension is installed
  ([syntax colours](reference.md#syntax-colours-in-the-code-panel)).
- The panel closes when its node is no longer drawn.

</details>

## Title bar and export

- ![Previous Pass](../images/icons/arrow-left.svg) _Previous Pass_ and
  ![Next Pass](../images/icons/arrow-right.svg) _Next Pass_
  ([Step through passes](follow-a-value.md#step-through-passes))
- ![Show Whole Graph](../images/icons/map.svg) _Show Whole Graph_ and, with a focus,
  ![Show Only Producers and Consumers](../images/icons/filter.svg) _Show Only Producers and
  Consumers_ ([Whole graph and narrowing](follow-a-value.md#whole-graph-and-narrowing))
- ![Show Hidden Nodes](../images/icons/eye.svg) _Show Hidden Nodes_ or
  ![Hide Hidden Nodes](../images/icons/eye-closed.svg) _Hide Hidden Nodes_, with hidden nodes
  ([Hide and unhide](follow-a-value.md#hide-and-unhide))
- ![Export Graph](../images/icons/export.svg) _Export Graph_

_Export Graph_ saves the graph as SVG or PNG, or copies it as PNG. Each comes in three
backgrounds: _Transparent_, _Light_ and _Dark_. The export is the whole graph, also the parts
outside the window, with its colours, fades, marks and picked lines.

<details><summary>Details</summary>

- _Transparent_ uses the current theme, without a background. _Light_ and _Dark_ use the
  current theme when it is of that kind; otherwise VS Code's default light or dark theme, and
  the extension's default colours.
- An export leaves out the way arrows, the line box, tooltips and menus.
- A PNG is drawn at twice the size, or less where a very large graph would pass the browser's
  limits for an image.
- _Save as…_ proposes a file named after the view, beside the dump: the view
  `%3 · canonicalize.mlir` saves as `3-canonicalize.svg`.

</details>

## Large graphs

A view with more than 1,000 nodes isn't drawn straight away, as laying it out can take a few
seconds. The graph asks first:

- _Draw anyway_ draws it, and draws large views without asking until the tab closes.
- _Show Only Focus_ leaves only the focus and pinned ops.

![The size guard: the warning with Draw anyway and Show Only Focus](../images/guide/27-size-guard.png)

Over 500 nodes, `Laying out N nodes…` shows at the bottom left while the layout runs.

## Legend

The colours and badges are those of
[Roles, levels and badges](follow-a-value.md#roles-levels-and-badges). This is how the graph
draws them.

**Nodes**

- **Box:** an op. Its label is its results and op name, without types:
  `%0 = arith.addf`, `%5:2 = scf.for`.
- **Fill and border in a role's colour:** a producer (blue), consumer (orange) or loop op
  (purple), paler at higher levels.
- **Green fill and thick green border:** the focus, or the probed node while one is probed.
- **Thin green border:** the focus, while another node is probed.
- **No fill, grey border:** any other node, related or plain. The tooltip tells them apart.
- **Box around other nodes:** an open region op, with its shown ops inside.
- **Box with a grey name and no chevron:** a context box. It only says whose region arguments
  are inside it; it can't be clicked.
- **Pill:** the loop variable of an open `scf.for`.

**Marks on a node**

- **▸ / ▾ before the label:** a closed or open region op. Click to open or close it.
- **▲ above, ▼ below:** way arrows, while the pointer is on the node. Filled: a click expands.
  Hollow: a click collapses.
- **Pushpin:** a [pinned](follow-a-value.md#pin) node.
- **Small grey line under the label:** its [tags](follow-a-value.md#tags).
- **White (or black) outline:** an op of the [co-focus](follow-a-value.md#co-focus).
- **Blue outline:** a node marked with **Ctrl+click**.
- **Faded:** off a [trace](follow-a-value.md#trace-to-focus), a hidden node drawn by _Show
  Hidden Nodes_, or away from a [picked line](#pick-a-line).
- **Tick on the top edge:** on an op with `ins(…)` and `outs(…)`, such as `linalg.generic`, the
  `ins` lines end left of it and the `outs` lines right of it.

**Inside an open region**

- **Band under the header:** the strip naming the region's arguments, each beside the line
  that brings its value. A grey name is unused; an underlined one is pinned.
- **_start_, _step_, _end_ in the strip:** the operands of an `scf.for`. Each stands for its
  value: hover, click or right-click it as you would the value.
- **Dashed outline with an italic name:** a section, one region of an op with several, such
  as `do` and `else`. Sections stand in region order.

![An open scf.for box: the strip naming the loop's arguments, the start, step and end lines joining into the loop variable, and the dashed carried line](../images/guide/20-scf-for.png)

![An open scf.while with its before and do sections, each with its own strip](../images/guide/21-sections.png)

**Lines**

- **Solid grey with an arrowhead:** a value flows to an op that uses it, into a region, or out
  of one.
- **Thick, in the text colour:** a line between the node the colours are about and a direct
  neighbour.
- **Dashed:** carried. A loop passes the value to its next iteration, from `scf.yield` back to
  the loop's argument.
- **Dotted grey:** a capture: a value defined outside a region and used inside it.
- **Orange-brown dots:** memory. A memref changed under another name, or by an op the memref
  has no line into ([memory flow](follow-a-value.md#memory-flow)).
- **Short orange-brown stub from an op's bottom:** the op modifies a memref it doesn't return.
- **Orange-brown arrowhead into an op:** the op modifies that memref.
- **Blue:** a [picked line](#pick-a-line).
- **Dot:** a value's line branches to its uses, or lines join.
- **Italic name beside a line:** the value on it, where the op has several results.

![Memory flow in the graph: orange-brown dotted lines, a stub with its memref name, and a change made under another name](../images/guide/22-memory-graph.png)

Hover a memory line for what it carries, such as `%m, modified as %s`.

<details><summary>Details</summary>

- Labels use the editor's font. An op name longer than 24 characters is cut at the front.
- An op that wraps another by name shows that name, such as `%1 = "onnx.Relu"`. The setting
  [`mlirPassLens.graph.quotedNameOps`](reference.md#settings) lists those ops.
- A context box goes when its argument does. A click on it is a click on empty space.
- A tag longer than 16 characters is cut. On an open region op, the tag line is in the box's
  header.
- The co-focus outline is thicker on the node the colours are about. Lines into the op end on
  the outline. A marked node's blue outline shows in exports.
- Way arrows show on the node the colours are about too, and on an open box while the pointer
  is inside it. Exports leave them out.
- The `ins`/`outs` tick: a second tick comes before operands in neither group, and an empty
  group still gets a little room. The setting
  [`mlirPassLens.graph.insAndOuts`](reference.md#settings) changes the order, or drops the
  tick.
- A strip names an argument with no line only when it is the focus or pinned.
- Sections are named by the keyword that opens the region. The first region is `before` in an
  `scf.while` and `then` in an `scf.if` with an `else`, and has no name otherwise.
- Each value leaves its op as one line, which branches to its uses at dots. Values come into a
  region box at its top and leave at its bottom.
- A line that runs on into another has no arrowhead. A value bound to a region argument runs
  on through the strip as the argument's line.
- In an `scf.for`, the carried line stays inside the loop's box and meets the argument's line
  under the strip. In an `scf.while`, the value `do` carries back comes up into `before` from
  below.
- Dashed lines also show what one iteration leaves in a memref for the next. Hover:
  `%m, as this iteration leaves it for the next`.
- A memref's line that runs past a region's ops is solid until it has the changes made in
  there. Hover: `%m, modified in the region`.
- On a picked line, dots and arrowheads take the line's colour.
- The orange-brown is the theme colour `mlirPassLens.modifiedLine`, and the focus green
  `mlirPassLens.focusForeground` ([theme colours](reference.md#theme-colours)).

</details>
