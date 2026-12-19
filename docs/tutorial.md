# Tutorial

A ten-minute tour of MLIR Pass Lens. Part 1 reads a pass dump: the IR printed after each
pass of a compile. Part 2 follows a value through the IR, and works on any MLIR file, so
you don't need a dump for it. The [user guide](user-guide.md) explains everything in full.

## Contents

- [Part 1: Pass dumps](#part-1-pass-dumps)
  1. [Open a dump](#1-open-a-dump)
  2. [Find a pass](#2-find-a-pass)
  3. [See what a pass changed](#3-see-what-a-pass-changed)
- [Part 2: Follow a value](#part-2-follow-a-value)
  1. [Open a navigation / graph view](#1-open-a-navigation--graph-view)
  2. [Read the view](#2-read-the-view)
  3. [Explore from there](#3-explore-from-there)
  4. [Look inside a region](#4-look-inside-a-region)
  5. [See it as a graph](#5-see-it-as-a-graph)
  6. [Step through passes](#6-step-through-passes)
- [Going further](#going-further)
- [Make a dump](#make-a-dump)

## Part 1: Pass dumps

### 1. Open a dump

1. Open the dump file in the editor.
2. Click the MLIR Pass Lens icon ![MLIR Pass Lens](images/icons/passes.svg) in the
   activity bar, the column of icons at the far left.
3. Click _Open Current File_.

More: [other ways to open](guide/open.md#ways-to-open), such as _Open Dump File…_ and
dump folders,
[several dumps at once](guide/open.md#several-dumps).

### 2. Find a pass

The list shows the passes in the order they ran. In IREE dumps they are grouped by
compiler phase (`input`, `global-optimization`, `dispatch-creation`, …), then by the op
each pass ran on. Passes that changed nothing are hidden.

1. Click the search icon ![Filter](images/icons/search.svg) in the view's title bar (_Filter_) and type part of a pass name.
2. Click a pass.

![The pass list grouped by phase, with the IR after a pass open beside it](images/pass-list.png)

The IR after the pass opens beside the list.

More: [grouping](guide/pass-list.md#grouping), [filter](guide/pass-list.md#filter).

### 3. See what a pass changed

1. Right-click a pass and choose _Diff with Previous_, or click the diff icon ![Diff with Previous](images/icons/diff.svg) beside it.

![Diff with Previous: the matmuls move into dispatch regions](images/diff.png)

The diff shows the IR before and after the pass. Here the pass wraps each matmul and its
bias-add into a `flow.dispatch.region`.

More: [diffs](guide/pass-list.md#diffs), including _Diff Before / After_ and comparing any two
passes.

## Part 2: Follow a value

### 1. Open a navigation / graph view

A navigation view or a graph view shows one value, called the focus, and the ops around
it. It works in any MLIR file: a pass from the pass list, a plain `.mlir` file, or a dump
file. In a dump file, the view shows the pass where the cursor is.

To open one on a value:

- Navigation view: put the cursor on the value and press **Ctrl+Alt+N**, or right-click
  the value and choose _MLIR Pass Lens_ › _Navigate Value_.
- Graph view: right-click the value and choose _MLIR Pass Lens_ › _Open in Graph_.

To open the whole pass with no focus:

- Navigation view: click ![Navigation View](images/icons/navigation-view.svg) _Navigation
  View_ in the editor's title bar.
- Graph view: click ![View as Graph](images/icons/type-hierarchy.svg) _View as Graph_ in
  the editor's title bar. This opens the navigation view and the graph view side by side.

More: [opening a view](guide/navigation-view.md#open-a-view).

### 2. Read the view

1. Click ![Collapse IR](images/icons/collapse-all.svg) _Collapse IR_ in the view's title bar.

![The navigation view focused on %17, with producers above and the consumer below](images/navigation-view.png)

The focus's producers show in blue, its consumers in orange, one step each way. Everything
else is folded into gaps. The badge on each line says how it relates to the focus:

| Badge  | Meaning                                                    |
| ------ | ---------------------------------------------------------- |
| ◆      | The focus.                                                 |
| ▲1, ▲2 | A producer, one or two steps up from the focus.            |
| ▼1, ▼2 | A consumer, one or two steps down.                         |
| ↻1     | On a loop with the focus: both a producer and a consumer.  |
| ◇      | Shown, but neither a producer nor a consumer of the focus. |

More: [all badges and levels](guide/follow-a-value.md#roles-levels-and-badges).

### 3. Explore from there

Hover a result name for its actions:

- ▲ / ▼ _Expand_ shows its producers or consumers.
- _Focus_ makes it the focus.
- _Probe_ colours only its direct producers and consumers, without moving the focus.

![The hover on a producer with its actions](images/hover.png)

The same from the keyboard, with the cursor on an op:

| Key               | Action                              |
| ----------------- | ----------------------------------- |
| Alt+Up / Alt+Down | Expand producers / consumers        |
| Enter             | _Focus Here_: make the op the focus |
| Space             | _Probe_ the op, or clear the probe  |
| Ctrl+Z / Ctrl+Y   | Undo / redo                         |

More: [hovers](guide/navigation-view.md#hovers), [keys](guide/navigation-view.md#keys).

### 4. Look inside a region

The view never goes into a region on its own.

1. Hover the name of an op with a region, such as a dispatch region or a
   `linalg.generic`, and click _Open region_.

![A dispatch region opened, its body numbered from the region's result](images/open-region.png)

The region's body shows. The ops that carry the data through it are numbered on from the
op: `▲0.1` is the terminator that hands out the result, `▲0.2` the op before it, and so
on. _Close region_ in the hover, or undo, closes it again.

More: [regions](guide/follow-a-value.md#regions).

### 5. See it as a graph

1. Click _View as Graph_ in the navigation view's title bar.

![The graph beside the navigation view, with a dispatch region open as a box](images/graph.png)

The graph opens beside the view, producers above and consumers below, in the same
colours. It follows every change in the view; an open region is a box around its body.

- Click a node to move the view's cursor to it.
- Double-click a node to _Probe_ it; click empty space to clear the probe.
- The small arrows above and below a node expand its producers and consumers.
- Drag to pan, scroll to zoom.

More: [graph view](guide/graph.md).

### 6. Step through passes

In a navigation view opened on a dump:

1. Click ![Next Pass](images/icons/arrow-right.svg) _Next Pass_ or ![Previous Pass](images/icons/arrow-left.svg) _Previous Pass_ in the view's title bar.

![The next pass, focused on the same op, renumbered from %17 to %15](images/next-pass.png)

The view opens on the neighbouring pass that changed the op, focused on the matching op
with as many levels shown, even when the pass renumbered it. The status bar says how it
was found, and the graph follows. In a dump printed with `--mlir-print-debuginfo`, ops are
matched by their `loc(...)`, so renamed or moved ops are still found.

More: [step through passes](guide/follow-a-value.md#step-through-passes).

## Going further

- [Trace](guide/follow-a-value.md#trace-to-focus) the paths between an op and the focus, and
  [hide](guide/follow-a-value.md#hide-and-unhide) ops you don't need.
- [Co-focus](guide/follow-a-value.md#co-focus): follow an op that a pass split into several, or
  several ops a pass fused into one.
- [Memory flow](guide/follow-a-value.md#memory-flow): follow data through memref buffers after
  bufferization.
- [Hide locations](guide/navigation-view.md#collapse-ir-and-hide-locations) in dumps printed with
  `--mlir-print-debuginfo`.
- [Export the graph](guide/graph.md#title-bar-and-export) as SVG or PNG.
- The [reference](guide/reference.md) lists every command, key and setting.

Report bugs and ask for features in
[Issues](https://github.com/omernazir-10xe/mlir-pass-lens/issues).

## Make a dump

MLIR prints the dumps to stderr, so send it to a file:

```sh
iree-compile model.mlir -o model.vmfb \
  --mlir-print-ir-after-all --mlir-disable-threading \
  2> dump.mlir
```

With `mlir-opt`, put the same flags after `input.mlir --pass-pipeline=...`. _Show Dump
Flags_ in the Command Palette lists the flags that make the best dumps.
