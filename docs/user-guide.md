# User guide

Everything MLIR Pass Lens does, feature by feature. For a first look, follow the
[tutorial](tutorial.md) instead; for a short overview, read the [README](../README.md).

Each symbol, colour and line style is explained once, in a section headed "Legend", and
the other sections link to it. The pictures are from the extension itself, on real IREE
dumps.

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

<!-- section 1: owner guide-a -->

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

![A real render with each kind of node and line labelled: op boxes in role colours, an open scf.for box with its strip and loop variable, a section, a pinned and a tagged node, and solid, dashed, dotted and memory lines](images/guide/19-graph-legend.png)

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

| Fill and border                              | Meaning                                                                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Role tint, 1px border in the role colour     | A producer (blue), consumer (orange) or loop op (purple), duller at each level.                                                           |
| Green tint, 2px green border                 | The node the colours are about: the focus, or the probed node while one is [probed](#probe).                                              |
| 1px green border                             | The focus while another node is probed, so you can still find it. Its fill is its role towards the probed node.                           |
| Editor background, 1px grey border           | Any other node: [related](#legend-roles-and-colours) and plain ops look the same in the graph. The node tooltip tells a related op apart. |
| Tint at 35% of the role colour, 1.5px border | An open region op's box. Its header has the same tint without a border.                                                                   |

The green is `mlirPassLens.focusForeground` and `mlirPassLens.focusBackground`,
and the grey is the theme's description colour (see
[Theme colours](#theme-colours)).

### Legend: node marks

| Mark                                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ▸ before the label                                | A closed region op. Click the chevron to open the region inside the graph ([Regions](#regions)).                                                                                                                                                                                                                                                                                                                                            |
| ▾ before the label, in a box's header             | An open region op. Click the chevron to close it.                                                                                                                                                                                                                                                                                                                                                                                           |
| Dashed grey outline with an italic name           | A section: one region of an open op with several. It is named by the keyword that opens the region (`do`, `else`, `case 2`, `default`); the first region is `before` in an `scf.while` and `then` in an `scf.if` with an `else`, and has no name otherwise. Sections stand in region order, so `before` is above `do`. The dashes are 4/3 at 60% opacity.                                                                                   |
| Band under a box's or section's header            | The strip naming the region's arguments, each beside the line that brings its value; names without a line come after the others. An argument nothing brings a value to is named only when it is the focus or pinned.                                                                                                                                                                                                                        |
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
| Solid, 1.2px, arrowhead                                | Grey                                                         | A value flows: to an op that uses it, into a region as the value of an argument, out of a region from its terminator to the op's result, or a memref modified in a region out of it.                                                                                               |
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
  in the hover. The graph opens beside the view when the view had a focus, and
  as a tab of its own in front of it when it had none. With nothing at the
  cursor it says `Put the cursor on an SSA value or an op first.`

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

- **Focus.** Green tint and a 2px green border ([Legend: nodes](#legend-nodes)).
  The focus's lines to its direct neighbours are 2px, in the text colour.
- **Probe.** Double-click a node to [probe](#probe) it: it takes the green tint
  and border, its direct producers turn blue and its direct consumers orange,
  every other node loses its colour, and the focus keeps a 1px green border.
  The navigation view follows. Double-click the focus to see only its direct
  neighbours, and again for all of them.
- **Trace.** While a [trace](#trace-to-focus) is shown, only the ops on it are
  coloured, and everything off it fades.
- **Co-focus.** Each op of the [co-focus](#co-focus) has the co-focus outline.
  While the colours are about the focus and there is no trace, only those ops,
  and what is shown in their regions, are coloured.
- **Hidden.** _Show Hidden Nodes_ draws [hidden](#hide-and-unhide) nodes and
  their lines faded. A hidden node can't be probed or marked; its menu has only
  _Unhide_.
- **Pinned** and **tagged** nodes carry the pushpin and the tag line
  ([Legend: node marks](#legend-node-marks)).

![A probed node in the graph with its direct producers and consumers coloured, the focus keeping its green border, and the node's tooltip](images/guide/24-graph-probe.png)

![The co-focus: white outlines in the graph beside the matching bars in the navigation view, and the status bar message](images/guide/28-co-focus.png)

### Mouse and keyboard

| Action                                           | What it does                                                                                                                                                                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Click a node                                     | Shows its code: the navigation view goes to it when the view is visible, or the [code panel](#code-panel) opens below the graph. No colours change. Marks are cleared.                                                 |
| Click a chevron (▸ or ▾)                         | Opens or closes the region.                                                                                                                                                                                            |
| Click a way arrow (▲ or ▼)                       | Expands or collapses the producers or consumers.                                                                                                                                                                       |
| Click empty space                                | With picked lines, lets go of them and does nothing else. Otherwise clears the marks and the probe, and clears the trace if there is one. In the probed op's own box it keeps the probe, so you can look around in it. |
| Click a line                                     | Nothing.                                                                                                                                                                                                               |
| Double-click a node                              | [Probes](#probe) it.                                                                                                                                                                                                   |
| Double-click a line                              | Picks it, or lets go of it if it is picked (see [Line box](#line-box)).                                                                                                                                                |
| Middle-click a node                              | _Focus Here_. Nothing on the focus itself.                                                                                                                                                                             |
| **Ctrl+click** (**Cmd+click** on macOS)          | Marks a node, or unmarks it. Right-click a marked node to act on all of them. On macOS, **Ctrl+click** opens the menu.                                                                                                 |
| Right-click                                      | Opens a [menu](#right-click-menus).                                                                                                                                                                                    |
| Drag                                             | Pans.                                                                                                                                                                                                                  |
| Wheel or touchpad scroll                         | Zooms around the pointer, from 0.02× to 4×.                                                                                                                                                                            |
| **Escape**                                       | Lets go of the picked lines, and closes an open menu.                                                                                                                                                                  |
| **Ctrl+Z** (**Cmd+Z**)                           | Undo in the view ([Undo and redo](#undo-and-redo)).                                                                                                                                                                    |
| **Ctrl+Y** or **Ctrl+Shift+Z** (**Cmd+Shift+Z**) | Redo.                                                                                                                                                                                                                  |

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

The first row is the producer, then `↓` and the value, then each consumer. For
a memory line the value row says how the memref changed, as the line's hover
does. A note in italics follows a row where the op alone doesn't say enough:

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
  [Theme colours](#theme-colours)).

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
you focus another op, until [Show Only Producers and Consumers](#narrowing-a-graph).

![A whole graph before and after Show Only Producers and Consumers, with the filter button in the graph's title bar](images/guide/29-show-only-producers-consumers.png)

_Export Graph_ has _Save as SVG (Transparent)…_, _Save as SVG (Light)…_,
_Save as SVG (Dark)…_, the same three for PNG, and _Copy as PNG (Transparent)_,
_Copy as PNG (Light)_ and _Copy as PNG (Dark)_.

- An export is the whole graph, not just what the window shows, with a 16px
  margin. Light and Dark use the colours of VS Code's default light and dark
  themes and the extension's default colours; Transparent uses the current
  theme without a background.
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
the middle at 1:1 instead. When the graph is drawn again, the focus stays where
it was on screen; a new focus is moved to the middle; without a focus, the node
you last clicked or right-clicked stays where it was. Panning and zooming are
never undo steps.

## 6. Step through passes

<!-- section 6: owner guide-b -->

## 7. Reference

<!-- section 7: owner guide-a -->
