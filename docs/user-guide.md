# User guide

<!-- intro: owner orchestrator -->

## Contents

<!-- contents: owner orchestrator -->

## 1. Open a dump

<!-- section 1: owner guide-a -->

## 2. Pass list and diffs

### Legend: pass list icons

<!-- section 2: owner guide-a -->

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
Roles and levels are worked out on the whole dump, not only on what the view shows: an op
the view reaches another way still gets its role and its full distance from the focus.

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

A view grows and shrinks one op at a time:

- _Expand Producers_ shows where the op's operands come from: the ops that define them,
  the values it captures into its regions, and with [memory flow](#memory-flow) the ops
  that last modified the memrefs it uses.
- _Expand Consumers_ shows the users of the result under the cursor, or of all the op's
  results on the op's name; for an op inside a region, the op its values leave to; and the
  next users of memrefs it modifies.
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

![An opened dispatch region in the navigation view, its body numbered ▼1.2 and on](images/guide/16-open-region.png)

### Probe

A probe answers "what feeds this op, and what uses it?" without moving the focus. Probe a
node (**Space**, the hover's _Probe_ link, _Probe / Clear Probe_ in the right-click menu,
or a double-click in the graph) and the colours are about it until you clear it:

- the probed node gets ● in the focus's colours;
- its direct producers get ▲ and its direct consumers ▼, with no level number;
- everything else is dull: grey badges, no colour ([roles](#legend-roles-and-colours));
- the focus keeps a green outline, so you can still find it.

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
traced ops are always shown. A trace ends when the focus changes, with _Show Only Focus_,
_Reset View_ and _Unfocus_, and when a _Levels_ choice, _Show Only Producers and
Consumers_ or a closed region takes one of its ops away.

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
are; not what lies beyond them. Hover one in the view for `Hidden · Unhide`, or right-click
it for _Unhide_; in the graph its menu has only _Unhide_. _Hide Hidden Nodes_ puts them
away again. Showing hidden nodes applies to the view and its graph together, changes no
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
`mlirPassLens.groupMark`, white in dark themes and black in light ones
([theme colours](#theme-colours)).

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

| Action             | Where                                                                      | What it does                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Focus Here_       | **Enter**, right-click, the hover's _Focus_ link, graph menu, middle-click | Makes the value under the cursor the focus (on an op's name, its first result, or the op if it has none), expanded one step each way. On an op the view shows, the view keeps everything it showed. A whole graph stays whole. Elsewhere only the expansions still reached stay. The trace ends; the co-focus stays if the new focus is in it. |
| _Unfocus_          | right-click (with a focus), the status bar's action picker, graph menu     | Drops the focus, its trace and co-focus. The view keeps showing what it did, with nothing marked.                                                                                                                                                                                                                                              |
| _Reset View_       | title bar, right-click, the status bar's action picker                     | Back to the focus with one step each way: expansions, the trace, hidden ops, open regions, the whole graph and pins all go. The focus, its co-focus and tags stay. Without a focus it only resets a whole graph, to the overview.                                                                                                              |
| _Show Only Focus_  | graph empty-space menu (with a focus), the graph's size guard              | Leaves the focus and pinned ops. Expansions, the trace, open regions, the whole graph and the co-focus go. The focus's arrows bring its neighbours back.                                                                                                                                                                                       |
| _Open in New View_ | **Alt+Enter**, right-click                                                 | Opens another navigation view of the same dump, focused on the value under the cursor, with its own state and history.                                                                                                                                                                                                                         |

### Narrowing a graph

These two are in the graph only, and need a focus. Each is one undo step, and the
navigation view follows.

_Show Only Producers and Consumers_ (the filter button in the graph's title bar, or its
empty-space menu) keeps the focus, the producers, consumers and loop ops shown now, the
co-focus and pinned ops. Related and plain ops go, and the whole graph is whole no more.
Use it to narrow a graph that opened whole down to what matters for the focus.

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

| Sample                                 | Meaning                                                                                                                                                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coloured line background               | The line shows an op or argument with a role: green focus, blue producer, orange consumer, purple loop op, grey related, shaded by [level](#legend-levels). Plain and dull ops have none.                                                                   |
| Badge column                           | One slot before every line, as wide as the widest badge, so the badges and the IR after them line up. An op's badge is on its first line, bold, in its role's colour ([roles](#legend-roles-and-colours), [badges](#legend-expanded-and-chain-end-badges)). |
| Pointer on a badge                     | The badge is clickable: a click expands that way, or collapses it when it is expanded. A loop op's badge works both ways. A chain's end, and a node the view doesn't show, can't be clicked.                                                                |
| Badge on an argument line              | A line that declares block arguments (a signature, a block label) carries the badge of its argument nearest the focus.                                                                                                                                      |
| ●                                      | The [probed](#probe) node.                                                                                                                                                                                                                                  |
| Grey badge, no background              | A dull node: outside what the colours are about (a probe, a trace or a co-focus).                                                                                                                                                                           |
| 1px green outline                      | The focus, while another node is probed.                                                                                                                                                                                                                    |
| Grey `▲1 %arg` before arguments        | Argument tips: each marked block argument's badge and name, in source order, after the symbol they belong to (`@f` in `func.func @f(...)`) or at the start of a block label.                                                                                |
| 2px bar on the left                    | Region bar: the body lines of a shown region op, in that op's colour (the innermost op's, when they nest); grey when the op is dull.                                                                                                                        |
| `↳` and an underlined name             | A captured use ([regions](#regions)): `↳` in the indentation, in the colour of the region op that captures the value, and the value's name underlined.                                                                                                      |
| 2px white or black bar after the badge | The [co-focus](#co-focus): on every line of each of its ops, their regions included.                                                                                                                                                                        |
| Text at 55% opacity                    | Context lines: the headers, block labels and closing braces of the ops around what is shown. Only while the view has a focus and no trace.                                                                                                                  |
| Text at 45% opacity                    | Lines off a [trace](#trace-to-focus) while there is one; otherwise the hidden nodes _Show Hidden Nodes_ draws ([hide](#hide-and-unhide)).                                                                                                                   |
| Brief white or black flash             | The lines an expansion just brought into view or reached. It holds for a quarter of a second, then fades over half a second.                                                                                                                                |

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
- _Open in Graph_ (right-click) opens a view focused at the cursor and its graph together;
  _View as Graph_ in the title bar opens a view with no focus and its graph
  ([section 5](#5-graph-view)).
- In a view, _Open in New View_ (**Alt+Enter**) opens another view on the value under the
  cursor ([new views](#reset-unfocus-and-new-views)).

In a file of several dumps, the view holds only the dump around the cursor, from its
header to the next. A view opens with all IR shown: _Collapse IR_ folds what it doesn't
show ([gaps](#gaps-and-locations)).

The tab is named after the focus and the pass:
`%17 · iree-dispatch-creation-form-dispatch-regions.mlir`, or `Navigation · …` without a
focus. The pass is the dump's pass argument, or the file name for a plain file. The document's first line is `// Navigation view`, then the whole dump.
It is read-only; only the folds and decorations change.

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

The focus itself has no `Reached:` line. Block arguments without an `ins` or `outs`
binding (a function's arguments, `iter_args`) have no hover: use the right-click menu on
them.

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

| Key                                              | Action                                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Alt+Up** / **Alt+Down**                        | _Expand Producers_ / _Expand Consumers_ of the op at the cursor (on an operand, only it).            |
| **Alt+Shift+Up** / **Alt+Shift+Down**            | _Collapse Producers_ / _Collapse Consumers_.                                                         |
| **Enter**                                        | _Focus Here_.                                                                                        |
| **Space**                                        | _Probe_ the op at the cursor, or clear the probe.                                                    |
| **Alt+Enter**                                    | _Open in New View_ (not while the find widget is open).                                              |
| **F12**, **Ctrl+click** (**Cmd+click** on macOS) | Go to the definition in the view. A hidden definition is expanded into view first, as one undo step. |
| **Ctrl+Z** (**Cmd+Z**)                           | _Undo_.                                                                                              |
| **Ctrl+Y**, **Ctrl+Shift+Z** (**Cmd+Shift+Z**)   | _Redo_.                                                                                              |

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

<!-- 5 nodes: owner guide-c -->

### Legend: node marks

<!-- 5 marks: owner guide-c -->

### Legend: lines

<!-- 5 lines: owner guide-c -->

<!-- section 5 rest: owner guide-c -->

## 6. Step through passes

_Previous Pass_ (←) and _Next Pass_ (→), in the title bar of a navigation view or of its
graph, open the same view on the neighbouring pass, focused on what the focus became
there. The new view takes the old one's place in its tab group. It shows as many levels
of producers and consumers as the old one did, stays whole if the graph was whole, and
keeps the IR collapsed if it was. An open graph goes along and shows the new pass; a step
from the graph gives the keyboard back to it, ready for the next step.

![Before and after Next Pass: the same dispatch region, renumbered, with the status bar message](images/guide/30-next-pass.png)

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

<!-- section 7: owner guide-a -->
