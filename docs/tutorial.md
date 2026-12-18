# Tutorial

This walks through MLIR Pass Lens on a real IREE dump: a small three-layer
MLP, compiled for the CPU. It takes about ten minutes. Each step names the
command, its shortcut if it has one, and where to click. The
[user guide](user-guide.md) explains each part in full.

## 1. Make a dump

The model is [`scripts/models/mlp.mlir`](../scripts/models/mlp.mlir). Compile it
with every pass printed, and send stderr (where MLIR prints the dumps) to a
file:

```sh
iree-compile scripts/models/mlp.mlir -o mlp.vmfb --iree-hal-target-device=local --iree-hal-local-target-device-backends=llvm-cpu --iree-llvmcpu-target-cpu=generic --mlir-print-ir-after-all --mlir-disable-threading 2> mlp.after.mlir
```

`mlp.after.mlir` holds about 950 passes. For your own dumps, the flags guide
(_Show Dump Flags_ in the Command Palette) lists the flags that make the
best dumps.

## 2. Open the dump

Click the MLIR Pass Lens icon in the activity bar, then _Open Dump File…_.
_Open Dump Folder…_ opens a folder written by `--mlir-print-ir-tree-dir`.
You can also right-click a file in the Explorer and choose _MLIR Pass Lens_ ›
_Open Dump File…_, or use _Open Recent Dump…_.
A large dump takes a few seconds: a bar moves at the top of the view until its
passes are listed.

To compare two compiles, open the second dump too, from the `…` menu in the view's
title bar. Each dump then has its own header in the pass list, with buttons to
reload and close it. The filter and the grouping apply to all of them.

![The MLIR Pass Lens view with no dump loaded](images/open-dump.png)

## 3. Find a pass

The pass list shows every pass in the order it ran. For IREE dumps it groups
them by compiler phase (`input`, `global-optimization`,
`dispatch-creation`, …), then by the op each pass ran on (here
`util.func @mlp`). Passes that changed nothing are hidden; the counts say how
many. Click a pass to open the IR after it.

![The pass list grouped by phase, with the IR after a pass open beside it](images/pass-list.png)

To find a pass by name, click the search icon in the view's title bar
(_Filter_) and type part of its name, here `dispatch-regions`. The filter
also matches pass class names and scopes. _Group By…_ in the `…` menu
switches between flat, by scope, by phase, and by phase then scope.

![The pass list filtered to dispatch-regions](images/filter.png)

## 4. See what a pass changed

Right-click `iree-dispatch-creation-form-dispatch-regions` and choose _Diff
with Previous_ (or click the diff icon beside the pass). The diff shows the
pass wrapping each matmul and its bias-add into a `flow.dispatch.region`.

![Diff with Previous: the matmuls move into dispatch regions](images/diff.png)

Also in the right-click menu: _Diff Before / After_ (for dumps printed with
`--mlir-print-ir-before-all`), and _Select for Compare_ then _Compare with
Selected_ for any two passes, also from two open dumps. With
`--mlir-print-debuginfo`, the toggle in the diff's title bar strips `loc(...)`
so renumbered locations don't show as changes.

## 5. Follow a value

Open the IR after `iree-dispatch-creation-form-dispatch-regions` again, put
the cursor on `%17` (the second dispatch region) and press **Ctrl+Alt+N**
(_Navigate Value_). A navigation view opens in a new tab: the same IR, with
`%17` as the focus, its producers in blue and its consumers in orange, one step
each way. Click _Collapse IR_ in the title bar to fold everything else into
gaps.

This works in any MLIR file, not only in a pass opened from the list:
right-click a value and choose _MLIR Pass Lens_ › _Navigate Value_ or _Open in
Graph_, or click _Navigation View_ or _View as Graph_ in the editor's title bar
for a view with no focus. In a dump file, such as `mlp.after.mlir` itself, the
view opens on the pass the cursor is in.

![The navigation view focused on %17, with producers above and the consumer below](images/navigation-view.png)

In a dump printed with `--mlir-print-debuginfo`, _Hide Locations_ in the title
bar hides every `loc(...)` and folds the `#loc` lines. Hover an op's result to
read its location, or the op's name if it has no result. Only the display
changes: copying and searching still include the hidden text, and passes are
still matched by location.

The badge on each line says how it relates to the focus:

| Badge                          | Meaning                                                       |
| ------------------------------ | ------------------------------------------------------------- |
| ◆                              | The focus.                                                    |
| ●                              | The probed op (_Probe_, see step 6).                          |
| ▲1, ▲2                         | A producer, one or two steps up from the focus.               |
| ▼1, ▼2                         | A consumer, one or two steps down.                            |
| ↻1                             | On a loop with the focus: both a producer and a consumer.     |
| △, ▽                           | A producer or consumer whose own producers or consumers show. |
| △, ▽ with a bar across the tip | The end of a chain: nothing produces it, or nothing uses it.  |
| ▲0.1                           | Inside an opened region (see step 7).                         |
| ◇                              | Shown, but neither a producer nor a consumer of the focus.    |

Keys in a navigation view:

| Key                           | Action                                               |
| ----------------------------- | ---------------------------------------------------- |
| Alt+Up / Alt+Down             | Expand producers / consumers of the op at the cursor |
| Alt+Shift+Up / Alt+Shift+Down | Collapse them again                                  |
| Enter                         | _Focus Here_: make the op at the cursor the focus    |
| Alt+Enter                     | _Open in New View_: the same, in a new tab           |
| Space                         | _Probe_ the op at the cursor, or clear the probe     |
| Ctrl+Z / Ctrl+Y               | Undo / redo                                          |
| F12 / Ctrl+click              | Go to the definition, showing it if it is hidden     |

_Show All IR_ in the title bar unfolds the gaps; _Raw Dump_ turns the view
back into the plain file.

## 6. Act from the hover

Hover a result name for its actions. Here, on the producer `%16`: the first
line says how it reaches the focus (`Reached: %17 ← here`), then ▲ / ▼
_Expand_ (or _Collapse_), _Focus_, _Trace_ (every op on the paths between it
and the focus; the rest fades until _Clear Trace_), _Hide_ (fold it away until
an expansion reaches it again), _Probe_ and, on an op with a region, _Open
region_ (step 7). To see what you hid, right-click and choose _MLIR Pass Lens_
› _Show Hidden Nodes_: hidden ops show faded where they were, in the view and
its graph, and their hover, or their menu in the graph, has _Unhide_.

On the focus, the hover has _Graph_, which opens the graph, in place of
_Focus_, _Trace_ and _Hide_. Below it, ▲ _Levels_ and ▼ _Levels_ show the
producers or consumers up to a level: 1, 3, 5, All, or a number you enter
with _Custom…_. Farther ones go, and so do ops that are neither, except with
All, which only adds.

_Probe_ answers "what feeds this op, and who uses it?" without moving the
focus: only the op's direct producers and consumers are coloured, and the
focus keeps a green outline. _Clear Probe_ brings the colours back. Space does
both for the op at the cursor.

![The hover on %16 with its actions](images/hover.png)

## 7. Look inside a region

Walks never go into a region on their own. To look inside `%17`'s dispatch
region, hover the op name and click _Open region_ (or right-click → _MLIR Pass
Lens_ › _Open Region_). The body shows, and what carries the data through it is
numbered on from the op: `▲0.1` is the `flow.return` that hands out the result,
`▲0.2` the `linalg.generic` before it, `▲0.3` the `linalg.matmul`. Region arguments
show the operand they stand for (`%in: f32 ← %23`): Ctrl+click the label to
go to `%23`.

![The dispatch region opened, its body numbered from the region's result](images/open-region.png)

_Close region_ in the hover, or undo, closes it again.

## 8. See it as a graph

Click _View as Graph_ in the navigation view's title bar, next to the ← and →
arrows. The graph opens beside the view and draws what the view shows, producers above and consumers below, and follows every
change in the view. The open region is a box around its body.

With no focus, the graph draws each function's ops. Loops and other regions in
a function start closed: click an op's › to open one. The button is in the
title bar of a plain `.mlir` file too, and opens the navigation view and the
graph together.

![The graph beside the navigation view, with the dispatch region open as a box](images/graph.png)

In the graph:

- The colours are the navigation view's: the focus green, its producers blue
  and its consumers orange, fading with each step.
- Click a node to see its code: the navigation view's cursor goes to it, or the
  code shows below the graph if the view isn't visible. No colours change.
- The code below the graph has the same `← %23` labels on region arguments as
  the navigation view. _Wrap_ above the code wraps long lines; copied code keeps
  its lines, and has no labels.
- Double-click a node to _Probe_ it: it turns green, its direct producers blue
  and its direct consumers orange, in the navigation view too. The focus keeps a
  green outline. It stays probed while you click other nodes.
- Click empty space to clear the probe, which also clears a trace. Empty space
  in the probed op's own box does nothing, so you can look around in it. While
  lines are picked, the click only lets go of them.
- Double-click the focus to see only its direct producers and consumers, and
  again for all of them.
- Middle-click a node to make it the focus.
- Hover a node to read how many steps before or after the focus it is.
- Each result of an op leaves it as one line, which branches to its uses: a dot
  shows where. An op with several results has a line for each one used, with its
  name beside it (`%r#0`, `%r#1`).
- A dotted line goes to an op that uses the value inside its closed region,
  not as an operand: here `%cst` into `%16`, and `%17` into `%20`. Open the
  region and the line goes on to the op inside that uses it.
- Double-click a line to see what it links: it and the nodes at its two ends
  stand out and everything else fades. On a line that splits, the part before
  the dot picks every branch, and a branch picks itself and the part back to
  the producer. Double-click another line to pick it too, and a picked line
  again to let go of it alone. While the pointer is on a picked line, a box
  beside it names the producer, the value and each consumer; a line into an
  open region names the argument, the op inside or the loop's `start`, `step`
  or `end` it ends at. On a part two picked lines share, the box is for the one
  picked first. The lines stay picked until you click empty space or press
  Escape; nothing else changes, and an export shows them picked, without the
  box. A plain click on a line does nothing.
- The small arrow above a node expands its producers; the one below expands
  its consumers.
- A › chevron opens a region; its ⌄ chevron closes it.
- When an argument of a region is shown, it sits on the box of the op that owns
  the region, with the region's other shown ops inside. If that op isn't in the
  view itself, its box has no chevron and a dimmed name. It is only there to show
  where the argument belongs: you can't select it, and it goes when the argument
  does.
- On an op written with `ins(…)` or `outs(…)` (`linalg.generic`, `linalg.matmul`,
  `iree_codegen.ukernel.generic` and the like), a short tick crosses the top
  edge. The `ins` lines end left of it and the `outs` lines right of it. In each
  group they come in the order that crosses fewest lines. A group with no
  operands still gets a little room, so the tick shows it is empty. Operands in
  neither group end past a second tick. A value in both groups has one line,
  which forks at a dot just above the op to both sides of the tick. Opened, the
  tick stays on the top edge, over the argument strip, and each line comes
  straight down to its argument. Hover the op to read which values are in each
  group (`ins: %A, %B`, `outs: %f`). Set `mlirPassLens.graph.insAndOuts` to
  `ordered` to keep each group in operand order, or to `free` to drop the tick
  and let the lines end anywhere.
- In an open `scf.for`, `start`, `step` and `end` stand for the values they are
  set to. Hover one to read which value (`step = %c1`); click,
  double-click, middle-click or right-click it as you would that value's node.
- Right-click a node for _Focus Here_, _Show Only This Node_, _Trace to Focus_,
  _Clear Trace_, _Hide_ and the region actions.
- _Collapse Sub-Regions_ and _Expand Sub-Regions_ close or open the regions
  directly inside an op, and leave those nested in them as they are. _Collapse
  All Sub-Regions_ and _Expand All Sub-Regions_ do it at any depth. Right-click
  the op, or empty space in its box.
- Outside every box, _Collapse Regions_, _Expand Regions_ and their _All_
  versions do the same for the whole graph, starting at the outermost ops.
- _Pin_ in that menu keeps a node in the graph whatever you focus, collapse or
  close next, until you _Unpin_ it. What it was expanded to doesn't stay with it.
- _Add Tag…_ in that menu asks for a tag, or several separated by commas, and
  writes them on a second, smaller line under the node's label (`check · bug 12`).
  On an open region, the line goes under the name in its box's header. Only as
  many tags as fit are shown, then how many more (`+1`), and a long one is cut;
  hover the node to read them all. _Edit Tags…_ changes them, and leaves the
  node without any when you clear the text. The view keeps them over a window
  reload, like pins, and undo takes a change back.
- Ctrl+click nodes (Cmd+click on macOS) to mark several, which get a solid
  outline against their border, in an exported image too; again takes one out. Right-click a marked one to _Hide_, _Pin_ or
  _Unpin_ them all in one step, which one undo takes back. The focus can't be
  hidden, so it is skipped. A plain click clears the marks.
- _Show Whole Graph_, in the title bar or by right-clicking empty space, adds
  the rest of the IR around the focus. Open regions stay open, the ones around
  what was already drawn open too, and the others are closed. It stays whole
  when you focus another op.
- _Show Only Focus_, by right-clicking empty space, leaves just the focus and
  pinned ops. Expand from there with the focus's arrows.
- _Show Only Producers and Consumers_, in the title bar (the filter icon) or by
  right-clicking empty space, keeps the focus, the producers, consumers and
  loop ops shown, and pinned ops. The rest goes, and the graph is no longer
  whole. It is the graph you would get by expanding only those from the
  navigation view, so their arrows work as usual. A region stays open while it
  shows the data's path through it; otherwise what is kept inside it shows in
  its box. Use it to narrow a whole graph down to what matters for the focus.
- _Show Only This Node_, by right-clicking a node, makes it the focus and
  leaves just it and pinned ops: _Focus Here_ and _Show Only Focus_ in one step.
- _Unfocus_ on the focus drops it. The graph keeps the same ops, without the
  producer and consumer colours.
- Drag to pan, scroll to zoom, Ctrl+Z / Ctrl+Y to undo and redo.
- Lost after panning? Right-click empty space: _Center on Focus_ moves the focus
  to the middle and keeps the zoom, _Center on Graph_ fits the whole graph in the
  window. A graph too large for that goes to its top, at normal size.
- The _Export Graph_ button in the graph's title bar saves the whole graph as
  SVG or PNG, or copies it as PNG: transparent, light or dark.

## 9. Step through the passes

The ← and → arrows in the navigation view's title bar (_Previous Pass_ /
_Next Pass_) open the same view on the neighbouring pass that changed the op,
focused on the matching op with as many levels shown. The status bar says how
the focus was found. Here the next pass renumbered `%17` to `%15`; without
locations in the dump, it was matched by op name.

![The next pass, focused on the same dispatch region, now %15](images/next-pass.png)

The graph has the same arrows in its title bar. It stays open in its tab and
shows the pass you step to, also when you step in the navigation view.

With `--mlir-print-debuginfo` in the dump, ops are matched by their
`loc(...)` instead, so renamed or moved ops are still found.

A pass can also turn one op into several at the same location, as when it
rewrites a `linalg.matmul` into a few `linalg.generic`s. The view then shows all
of them, the _co-focus_, with a white bar beside them in the editor and a white outline in the
graph (black in light themes). Every other op turns grey; probe one to see its
own producers and consumers in colour. The status bar says how many ops there
are. The focus goes to the one that stands for the original: its result is used
outside the co-focus. ← from any op of the co-focus goes back to the `linalg.matmul`.
An op nested in another op's region counts as part of that op. Ops that were at
the location before the pass and are still there, such as the padding of a
convolution, are left out, and the status bar says so: _2 of 4 ops at this
location_. The marks stay while the focus is in the co-focus.

It works the other way round too, when a pass makes one op of several and gives
it all their locations: `loc(fused["a.mlir":4:8, "a.mlir":5:8])`. IREE does this
when it puts dispatches in a `stream.async.execute`. ← from the
`stream.async.execute` shows and marks all of those dispatches, and the status
bar says _3 of 4 ops at this fused location_: a constant at one of their
locations was there before and after. A pass that keeps only one of the
locations, as `linalg-fuse-elementwise-ops` does, leaves nothing to find the
others by.

## 10. Follow data through memory

After bufferization, data also flows through memref buffers. Filter the pass
list to `comprehensive-bufferize` and open the first entry (the first
matmul's dispatch). Put the cursor on the last `linalg.generic`, which copies
the result buffer `%4`, and press Ctrl+Alt+N. Its producer is the `scf.forall`
that wrote `%4` before it, although no SSA value connects them. An op that
modifies a memref is its producer from there on, so going further up leads
through every op that modified it before. The hover on a memref names the op
that last modified it. Hover the `linalg.generic`'s `%4` and click _Expand
This Operand_ to go on up to the `hal.interface.binding.subspan` that makes
`%4`.

In the graph, orange arrowheads show that `scf.forall` modifies `%4`: the line
of `%4` into the op ends in one, and another points out of the op's bottom,
where the line of `%4` goes on.

![Memory flow: the scf.forall that writes the buffer is a producer of the copy that reads it, with orange arrowheads in and out of it in the graph](images/memory.png)

If the op that last modified the buffer used another name for it, such as a
subview's, an orange line in the graph runs from that op into the line of the
name used, and an orange label at the end of the line in the text tells you:
`← %m as %s at line 12`.

Turn this off with the `mlirPassLens.navigation.memoryFlow` setting.

## Next

The [user guide](user-guide.md) explains every view, badge, colour and line
in detail, and its [reference](user-guide.md#7-reference) lists every command,
key and setting. Report bugs and ask for features in
[Issues](https://github.com/omernazir-10xe/mlir-pass-lens/issues).
