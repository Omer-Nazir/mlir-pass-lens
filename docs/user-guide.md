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
