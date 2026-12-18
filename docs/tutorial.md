# Tutorial

This walks through MLIR Pass Lens on a real IREE dump: a small three-layer
MLP, compiled for the CPU. It takes about ten minutes. Each step names the
command, its shortcut if it has one, and where to click. The
[user guide](user-guide.md) explains each part in full.

## Contents

- [1. Make a dump](#1-make-a-dump)
- [2. Open the dump](#2-open-the-dump)
- [3. Find a pass](#3-find-a-pass)
- [4. See what a pass changed](#4-see-what-a-pass-changed)
- [5. Follow a value](#5-follow-a-value)
- [6. Act from the hover](#6-act-from-the-hover)
- [7. Look inside a region](#7-look-inside-a-region)
- [8. See it as a graph](#8-see-it-as-a-graph)
- [9. Step through the passes](#9-step-through-the-passes)
- [10. Follow data through memory](#10-follow-data-through-memory)
- [Next](#next)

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
Other ways to open a dump:

- _Open Dump Folder…_, for a folder written by `--mlir-print-ir-tree-dir`.
- Right-click a file in the Explorer and choose _MLIR Pass Lens_ › _Open Dump
  File…_.
- _Open Recent Dump…_.

A large dump takes a few seconds: a bar moves at the top of the view until its
passes are listed.

You don't need the pass list to look at a value. In any MLIR file:

- right-click it and choose _MLIR Pass Lens_ › _Navigate Value_ or _Open in
  Graph_;
- or click _Navigation View_ or _View as Graph_ in the title bar.

In a dump, they open on the pass the cursor is in (steps 5 and 8).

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

Hover a result name for its actions. Here, on the producer `%16`:

- The first line says how it reaches the focus (`Reached: %17 ← here`).
- ▲ / ▼ _Expand_ (or _Collapse_) shows its producers or consumers.
- _Focus_ makes it the focus.
- _Trace_ keeps every op on the paths between it and the focus; the rest fades
  until _Clear Trace_.
- _Hide_ folds it away until an expansion reaches it again. Right-click →
  _MLIR Pass Lens_ › _Show Hidden Nodes_ shows hidden ops faded, with _Unhide_
  in their hover.
- _Probe_ answers "what feeds this op, and who uses it?" without moving the
  focus: only its direct producers and consumers are coloured, and the focus
  keeps a green outline. _Clear Probe_, or Space, brings the colours back.
- _Open region_, on an op with a region (step 7).

On the focus, the hover has _Graph_ in place of _Focus_, _Trace_ and _Hide_,
and ▲ / ▼ _Levels_ to show producers or consumers up to a level: 1, 3, 5, All
or _Custom…_.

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
  and its consumers orange.
- Click a node to see its code: the navigation view's cursor goes to it.
- Double-click a node to _Probe_ it; click empty space to clear the probe.
- Middle-click a node to make it the focus.
- The small arrows above and below a node expand its producers and consumers.
- A › chevron opens a region; ⌄ closes it.
- A dotted line goes to an op that uses the value inside its closed region:
  here `%cst` into `%16`.
- Right-click a node or empty space for more: _Hide_, _Pin_, _Add Tag…_,
  _Show Whole Graph_, _Center on Graph_ and others.
- Drag to pan, scroll to zoom, Ctrl+Z / Ctrl+Y to undo and redo.
- _Export Graph_ in the title bar saves it as SVG or PNG.

The [user guide's graph section](user-guide.md#5-graph-view) explains every
node, line and menu.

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
