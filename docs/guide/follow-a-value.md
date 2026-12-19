# Follow a value

A navigation view and a graph show the same thing: what you do in one, the other shows.
This page explains the ideas they share. How each view draws them is on its own page:
[navigation view](navigation-view.md) and [graph](graph.md). To open a view, see
[Open a view](navigation-view.md#open-a-view).

[User guide](../user-guide.md) › Follow a value

## Contents

- [The focus](#the-focus)
- [Roles, levels and badges](#roles-levels-and-badges)
- [Expand and collapse](#expand-and-collapse)
- [Regions](#regions)
- [Probe](#probe)
- [Trace to Focus](#trace-to-focus)
- [Hide and unhide](#hide-and-unhide)
- [Pin](#pin)
- [Tags](#tags)
- [Memory flow](#memory-flow)
- [Co-focus](#co-focus)
- [Undo and redo](#undo-and-redo)
- [Focus, unfocus and reset](#focus-unfocus-and-reset)
- [Whole graph and narrowing](#whole-graph-and-narrowing)
- [Step through passes](#step-through-passes)

## The focus

The focus is the value or op a view is about. When a view opens, the focus is the value
under the cursor. If the cursor is on no value, it is the op on the cursor's line: its first
result, or the op itself if it has no results.

A new view shows the focus and one step each way: its direct producers and consumers.
Every other op is marked by how it stands to the focus: its [role and level](#roles-levels-and-badges).

A view can also have no focus. It then shows the whole IR with nothing marked. You get one
from the ![Navigation View](../images/icons/navigation-view.svg) _Navigation View_ and
![View as Graph](../images/icons/type-hierarchy.svg) _View as Graph_ buttons, and after
[_Unfocus_](#focus-unfocus-and-reset).

## Roles, levels and badges

Each op and block argument a view shows has one role, drawn as a badge and a colour. Both
views use the same badges and colours.

| Badge | Role     | Meaning                                                                 |
| ----- | -------- | ----------------------------------------------------------------------- |
| ◆     | Focus    | The value or op the view is about. Green.                               |
| ▲     | Producer | The focus depends on it. Blue.                                          |
| ▼     | Consumer | It depends on the focus. Orange.                                        |
| ↻     | Loop     | Both: a loop carries data from the focus back round to it. Purple.      |
| ◇     | Related  | Shown, but neither a producer nor a consumer of the focus. Grey.        |
| ●     | Probed   | The node a [probe](#probe) is about. Green.                             |
| none  | Plain    | In an [open region](#regions), but off the data's path through it.      |
| grey  | Dull     | Outside what the colours are about now: a probe, a trace or a co-focus. |

![The roles' badges and colours in a dark and a light theme](../images/guide/08-roles.png)

**Levels.** A producer, consumer or loop op has a number after its badge: how many steps it
is from the focus, by the shortest way.

- `▲1` is a direct producer, `▲2` a producer two steps away.
- Inside an [open region](#regions) the number goes on with a dot: `▼1.2` is two steps into
  the region of a level-1 consumer. `▲0.1` is inside the focus's own region.
- `↻1` is the nearer of a loop op's two levels. Its hover gives both.
- `▲` and `▼` with no number are the direct neighbours of a [probed](#probe) node.

The colour also shows the level: strong at level 1, paler at each level up to 5.

![The same op as a level-1 producer and as a level-4 producer](../images/guide/09-levels.png)

**Solid and hollow badges.** A badge also says whether there is more to see that way:

- Solid ▲ or ▼: that way isn't expanded yet. Click the badge to expand it.
- Hollow △ or ▽: that way is expanded. Click to collapse it.
- △ or ▽ with a bar across the tip: the end of a chain. The op has no producers (or no
  consumers) anywhere in the dump, so there is nothing to expand. A function argument is
  one: a producer with no producers.
- ↻ has no hollow form. A click expands both ways, or collapses both when both are expanded.

![Solid, hollow and chain-end badges](../images/guide/11-badges.png)

<details><summary>Details</summary>

- Roles and levels are worked out on the whole dump. An op the view reaches some other way
  still gets its role and its full distance from the focus.
- A loop's `scf.yield` that carries a value into a producer argument counts as a producer.
- Related ops are, for example, the other users of a producer, or ops an earlier focus
  showed.
- Steps into a region are a little paler than the region's op, but never as pale as the
  next level.
- The focus, a probed node and related ops have no level.
- The focus and related colours can be changed in your theme; the producer, consumer and
  loop colours are fixed ([theme colours](reference.md#theme-colours)).

</details>

## Expand and collapse

Grow or shrink the view one op at a time.

| To                 | Navigation view                               | Graph                         |
| ------------------ | --------------------------------------------- | ----------------------------- |
| Expand producers   | **Alt+Up**, or click a solid ▲ badge          | Click the ▲ arrow on the node |
| Expand consumers   | **Alt+Down**, or click a solid ▼ badge        | Click the ▼ arrow on the node |
| Collapse producers | **Alt+Shift+Up**, or click a hollow △ badge   | Click the hollow △ arrow      |
| Collapse consumers | **Alt+Shift+Down**, or click a hollow ▽ badge | Click the hollow ▽ arrow      |

The same actions are in the right-click menu and the [hover](navigation-view.md#hovers). A
menu or hover offers an action only when it would change the view.

- _Expand Producers_ shows the ops that define the op's operands.
- _Expand Consumers_ shows the ops that use its results. With the cursor on one result, only
  that result's users.
- _Expand This Operand_ shows the producer of one operand only. Put the cursor on the operand
  and press **Alt+Up**. _Collapse This Operand_ takes it away again.
- _Collapse Producers_ and _Collapse Consumers_ take an expansion away, with everything only
  it showed.

**Levels.** On the focus, choose how far each way goes: `▲ Levels: 1 · 3 · 5 · All · Custom…`
for producers, and the same with ▼ for consumers. They are in the focus's hover and its
graph menu.

- A number shows exactly the producers (or consumers) up to that many steps away. Farther
  ones go, and so do related ops. The other way stays as it is.
- _All_ expands that way until nothing new is reached.
- _Custom…_ asks for a number of levels.

<details><summary>Details</summary>

- Producers also include the values an op captures into its regions, and with
  [memory flow](#memory-flow) the ops that last modified the memrefs it uses.
- Consumers of an op inside a region include the op its values leave to, and with memory flow
  the next users of the memrefs it modifies.
- Expanding shows a [hidden](#hide-and-unhide) op again if the expansion reaches it.
- A collapse also takes away what an earlier focus had shown through that expansion.
- A _Levels_ number also ends a [trace](#trace-to-focus) that reaches farther. _All_ takes
  nothing away.

</details>

## Regions

Look inside an op that has a body, such as `linalg.generic` or `scf.for`.

- _Open Region_ shows the block arguments and ops directly inside the op. Region ops inside it
  stay closed. Use the hover's `Open region (N ops)` link, the right-click menu, or the ▸
  chevron on the node in the graph.
- _Close Region_ takes the body away again. Use the hover, the right-click menu or the ▾
  chevron.
- In the graph, a node's menu has _Expand Sub-Regions_ and _Collapse Sub-Regions_ for the
  regions directly inside it, and _Expand All Sub-Regions_ and _Collapse All Sub-Regions_ for
  every depth. On empty space, _Expand Regions_, _Collapse Regions_ and their _All_ forms do the
  same for the whole graph.

Inside an open region, the ops on the data's path are numbered on from the region's op, such
as `▲0.1` or `▼1.2`. The other ops there are plain: shown, with no badge.

A value defined outside a region op and used inside its body is captured. When the view shows
both the value and the region op, the line of that use shows too, marked `↳`.

![An opened region in the navigation view, its body numbered ▲0.1 and on](../images/open-region.png)

<details><summary>Details</summary>

- Walks never go into a region on their own, but they do come out of one: from a body's
  `linalg.yield` to the `linalg.generic`'s result, for example.
- A value bound to a region argument (`outs(%5)` to `%out`) counts as used by the region's op.
- For a consumer, the data's path starts where the focus's data comes in: the arguments bound
  to it, and the ops that use it captured. For a producer, it goes back from the terminator. A
  loop op's region is on both paths.
- An op in an open region that you reach by expanding is related, not plain.
- _Close Region_ also takes away what an earlier focus or a trace inside the region kept shown.
  What they showed outside the region stays. On a region around the focus, only the rest of
  the body goes.

</details>

## Probe

Ask "what feeds this op, and what uses it?" without moving the focus.

Press **Space** on it in the navigation view, or double-click it in the graph. Do the same
again to clear the probe. It is also the hover's _Probe_ link and _Probe / Clear Probe_ in the
right-click menu.

While a node is probed:

- it gets the ● badge, or keeps ◆ if it is the focus;
- its direct producers and consumers get ▲ and ▼, with no level;
- everything else is dull;
- the focus keeps an outline, so you can still find it.

Probing the focus shows only its direct neighbours. Probe it again to see all levels.

![A probe in the navigation view: the probed op ●, its neighbours ▲ and ▼, grey badges elsewhere, and the outlined focus](../images/guide/13-probe.png)

<details><summary>Details</summary>

- A probe changes only colours. It is no undo step, and isn't kept over a window reload.
- It clears by itself when the focus changes, when a trace is made, or when the probed node
  leaves the view.
- The navigation view also marks direct neighbours it doesn't show, on the lines on screen,
  while all IR is shown.

</details>

## Trace to Focus

See how a value is connected to the focus.

Run _Trace to Focus_ from the right-click menu, the hover's _Trace_ link, or the graph's node
menu, on anything but the focus.

- If data flows between the value and the focus, either way, the trace holds every op on
  every path between them.
- If not, a picker offers what it can find: _Common source_, the nearest op both depend on,
  or _Meeting point_, the nearest op that depends on both.

The traced ops keep their colours and everything else fades. Hover a traced op's result for
a breadcrumb such as `Trace: %a ◀ %b ▶ %c`: one shortest chain from the focus, where ◀ steps
to a producer and ▶ to a consumer. Each step links to its line. Below it:

- _Next Connection_ moves to the next nearest common source or meeting point, when there is
  more than one.
- ![Clear Trace](../images/icons/clear-all.svg) _Clear Trace_ ends the trace. It is also in
  the view's title bar, the right-click menu and the graph's menu on a traced node.

![A trace in the navigation view: the breadcrumb hover, faded lines off the trace, and marks in the scrollbar](../images/guide/14-trace.png)

<details><summary>Details</summary>

- By default, constants and function arguments are not offered as common sources, as
  nearly everything shares them. The setting
  [`mlirPassLens.trace.skipTrivialSources`](reference.md#settings) changes this.
- A breadcrumb for a trace with more ops than the chain ends `(+N more ops on other paths)`.
- The traced ops are shown, unless you hide one.
- A trace ends when the focus changes, and with _Show Only Focus_, _Reset View_ and _Unfocus_.
  It also ends when a _Levels_ number, _Show Only Producers and Consumers_ or a closed region
  takes one of its ops away.

</details>

## Hide and unhide

Take an op or argument out of the view, with what the view showed only through it.

Use _Hide_ in the right-click menu, the hover's _Hide_ link, or the graph's node menu. The
focus can't be hidden.

To bring nodes back:

- ![Show Hidden Nodes](../images/icons/eye.svg) _Show Hidden Nodes_ draws the hidden nodes
  faded, where they are. Hover one for `Hidden · Unhide`, or right-click it for _Unhide_.
  _Hide Hidden Nodes_ puts them away again. Both are in the right-click menu, the status
  bar's picker and the graph's title bar.
- _Unhide All_ brings them all back. It is in the right-click menu, the status bar's picker
  and the graph's empty-space menu.
- An expansion that reaches a hidden node shows it again, and so does _Go to Definition_ on a
  use of it.

![Show Hidden Nodes in the navigation view: hidden lines faded, with the Unhide hover](../images/guide/17-hidden-nodes.png)

<details><summary>Details</summary>

- A hidden node stops walks: nothing beyond it shows through it.
- In a view without a focus, only the node and what is inside it go.
- A node that becomes the focus is unhidden. Hiding a pinned node unpins it.
- _Unhide_ brings a node back as it was, with what was reached only through it.
- _Show Hidden Nodes_ draws only the hidden nodes, not what lies beyond them. It applies to the
  view and its graph together, is no undo step, and is off again after a window reload.

</details>

## Pin

Keep a node in view whatever else changes. Pins are in the graph only.

Right-click a node in the graph and choose _Pin_; _Unpin_ lets it go. _Unpin All_, in the
graph's empty-space menu, unpins every node, and so does _Reset View_.

A pinned node stays through a new focus, a _Levels_ choice, a closed region, a collapse and
_Show Only Focus_. It keeps only itself, not what it was expanded to. The graph draws a
pushpin on it. The navigation view shows it like any other op, and its hover's `Reached:`
path says `⋯ pinned ⋯`. Pins are kept over a window reload.

## Tags

Write your own notes on a node. Tags are in the graph only.

Right-click a node in the graph and choose _Add Tag…_. Type a tag, or several separated by
commas. _Edit Tags…_, on a tagged node, shows them all to change; leave it empty to remove
them all.

Tags change nothing that is shown. The graph draws them under the node's label; the
navigation view doesn't show them. They stay on a node while it is out of view, are kept over
a window reload, and undo takes a change back.

## Memory flow

After bufferization, data also flows through memref buffers. No SSA value connects the op
that writes a buffer to the op that reads it. Memory flow fills that gap: an op that modifies
a memref is the producer of the memref's later users, until another op modifies it.
Expansions, traces and roles all follow it.

- The navigation view writes `← %m as %s at line N` at the end of a line when the memref was
  last modified under another name. A memref operand's hover names the ops that last
  modified it. See [navigation view](navigation-view.md#legend).
- The graph draws memory lines in orange-brown dots. See [graph](graph.md#legend).

Memory flow is on by default. The setting
[`mlirPassLens.navigation.memoryFlow`](reference.md#settings) turns it off, for views opened
after the change.

<details><summary>Details</summary>

- Views, loop arguments and bindings that name the same buffer count as one memref.
- A loop or an `scf.if` modifies what the ops in it modify.
- Some of it is assumed, because the text doesn't say: a call, or an unknown op without
  results, modifies every memref it is given, and two function arguments are never the same
  buffer.
- In an `scf.for` or `scf.while`, a memref modified later in the body is what the next
  iteration reads. The hover says `in the iteration before`.

</details>

## Co-focus

A pass can turn one op into several at the same location, for example one `linalg.matmul`
into a few `linalg.generic`s. When you [step](#step-through-passes) to that pass, the view
follows all of them. Together they are the co-focus.

- One of them becomes the focus. Every op outside the co-focus turns dull;
  [probe](#probe) one to see its own neighbours.
- The navigation view marks the co-focus with a bar beside the badges and in the scrollbar.
  The graph draws an outline around each of its ops.
- When the pass left some ops at the location alone, the status bar says how many are in the
  co-focus, such as `2 of 4 ops at this location`.

It works the other way too. When a pass fuses several ops into one and keeps all their
locations, `loc(fused[...])`, stepping back from that op finds all the ops it was made of.

![The co-focus: outlines in the graph beside the matching bars in the navigation view, and the status bar message](../images/guide/28-co-focus.png)

<details><summary>Details</summary>

- The focus is the op that stands for the original: the last one whose result, or whose
  write to memory, is used outside the co-focus. A `yield` or `return` is never chosen.
- An op nested in another op's region counts as part of that op.
- Ops the pass left alone are left out: kinds of op (the same name and location) that are
  there as many times after the pass as before, such as the padding of a convolution.
- The co-focus stays while the focus is one of its ops: _Focus Here_ on another of them, and
  _Reset View_, keep it. Focusing an op outside it, _Unfocus_, _Show Only Focus_ and _Show
  Only This Node_ end it. Closing a region drops the ops inside.
- A pass that fuses ops but keeps only one of their locations leaves nothing to find the
  others by.
- The co-focus colour is the theme colour `mlirPassLens.groupMark`
  ([theme colours](reference.md#theme-colours)).

</details>

## Undo and redo

Each navigation view has its own undo history, and its graph shares it. Press **Ctrl+Z** to
undo and **Ctrl+Y** or **Ctrl+Shift+Z** to redo (**Cmd+Z** and **Cmd+Shift+Z** on macOS),
in the view or its graph. _Undo_ and _Redo_ are also in the view's `…` menu, the right-click
menu and the status bar's picker.

Every change to what a view shows or marks is one undo step. Undo puts the cursor back on the
op the change was about.

These change only what is drawn, so they are not undo steps: a probe, _Show Hidden Nodes_,
_Collapse IR_ and _Show All IR_, _Hide Locations_ and _Show Locations_, and panning or zooming
the graph. The history isn't kept over a window reload.

## Focus, unfocus and reset

- **_Focus Here_** makes the value under the cursor the focus, with one step each way. Press
  **Enter** in the navigation view or middle-click a node in the graph. It is also the
  hover's _Focus_ link and in the right-click menus. If the op was already shown, the view
  keeps what it showed.
- **_Unfocus_** drops the focus. The view keeps showing what it did, with nothing marked. It is
  in the right-click menus and the status bar's picker.
- **![Reset View](../images/icons/discard.svg) _Reset View_** goes back to the focus with one
  step each way. Expansions, the trace, hidden ops, open regions, the whole graph and pins all
  go; the focus, the co-focus and tags stay. It is in the view's title bar, the right-click
  menu and the status bar's picker.
- **_Show Only Focus_** leaves only the focus and pinned ops. It is in the graph's empty-space
  menu and in the warning a [large graph](graph.md#large-graphs) shows.
- **_Open in New View_** opens another navigation view of the same dump, focused on the value
  under the cursor, with its own state and history. Press **Alt+Enter** or use the
  right-click menu.

<details><summary>Details</summary>

- After _Focus Here_ on an op the view didn't show, only the expansions it still reaches
  stay. A whole graph stays whole. The trace ends; the co-focus stays if the new focus is in
  it.
- _Unfocus_ also ends the trace and the co-focus.
- _Reset View_ in a view without a focus only resets a whole graph, back to the overview.
- _Show Only Focus_ also ends the trace and co-focus, and makes a whole graph no longer whole.
  The focus's arrows bring its neighbours back.

</details>

## Whole graph and narrowing

These are in the graph only. Each is one undo step, and the navigation view follows.

- **![Show Whole Graph](../images/icons/map.svg) _Show Whole Graph_**, in the graph's title
  bar, adds the rest of the IR around the focus. The graph stays whole when you focus another
  op.
- **![Show Only Producers and Consumers](../images/icons/filter.svg) _Show Only Producers and
  Consumers_**, in the graph's title bar, narrows a whole graph back down. It keeps the focus,
  the producers, consumers and loop ops shown now, the co-focus and pinned ops. Related and
  plain ops go. It needs a focus.
- **_Show Only This Node_**, in a node's menu, makes the node the focus and keeps only it and
  the pinned ops.

![A whole graph before and after Show Only Producers and Consumers](../images/guide/29-show-only-producers-consumers.png)

<details><summary>Details</summary>

- _Show Whole Graph_ keeps the focus and its expansions, and the regions open now. It opens the
  regions around what was shown and closes the rest; with nothing open at the top, it opens
  the functions but nothing in them. Hidden ops come back.
- A graph opened without a focus is whole from the start.
- A graph stops being whole with _Show Only Producers and Consumers_, _Show Only Focus_, a
  _Levels_ number or _Reset View_.
- After _Show Only Producers and Consumers_, what is kept hangs from the focus as if you had
  expanded it from there, so badges and arrows work as usual. Your own expansions that show
  only kept ops stay.
- A region stays open only if it holds kept ops on the data's path through it. Such a region
  still shows its whole body. Other kept ops show in their enclosing op's box.
- A trace stays only if all its ops are kept. When the graph isn't whole and nothing would go,
  nothing happens.

</details>

## Step through passes

See what the focus became in the next or previous pass.

Click ![Previous Pass](../images/icons/arrow-left.svg) _Previous Pass_ or
![Next Pass](../images/icons/arrow-right.svg) _Next Pass_ in the title bar of a navigation view
or its graph. The view moves to the neighbouring pass, focused on what the focus became there.

- It takes the old view's place in the same tab. It shows as many levels as before, stays whole
  if the graph was whole, and keeps the IR collapsed if it was. An open graph goes along.
- It skips passes that would show nothing new for the op: unchanged passes and containers.
  It stops only at a pass on the same op, an op around it or an op inside it, never on a
  sibling such as another function.
- For a few seconds the status bar says how the focus was found, such as
  `Focus followed from cse by location`.
- If the op became several ops, they all become the [co-focus](#co-focus).
- A view without a focus steps to the next pass without a focus.

The messages it can show are listed in [Messages](reference.md#messages).

![After Next Pass: the view and graph in the next pass, focused on the same op, with the status bar message](../images/next-pass.png)

<details><summary>Which pass is next</summary>

- From a dump opened in the pass list, a step walks the pass list's entries and skips
  containers and unchanged passes
  ([unchanged passes](pass-list.md#unchanged-passes-and-containers)). With _Show Unchanged
  Passes_ on, it stops at unchanged passes too.
- From a file of dumps opened as a plain file, it walks the dumps between the headers and
  skips those whose text is the same as the current one, apart from locations and trailing
  whitespace.

</details>

<details><summary>How the focus is found</summary>

The new focus is looked for in this order:

1. **By location:** the op with the same `loc(...)` in the new dump. This needs a dump made
   with `--mlir-print-debuginfo`, and finds an op that was renamed or moved.
2. **By fused location:** the op is gone and its location is part of a `loc(fused[...])` in
   the new dump; or the other way round.
3. **By op name and position:** the op of the same name in the same place among the ops of
   that name, when the pass kept their number; otherwise the op of that name nearest to the
   same place in the text.

A focused value maps to the same result of the op found, or to the same argument of its
region. When the focus was nested in an op at the same location and the new dump has nothing
that deep there, the op around it stands in for it.

</details>
