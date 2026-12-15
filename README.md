# MLIR Pass Lens

Read MLIR pass dumps in VS Code: see the passes in the order they ran, compare
any two, and follow a value through its producers and consumers. Works on plain
text from `mlir-opt`, IREE, Triton, torch-mlir and the like; no MLIR toolchain
needed.

New here? The [tutorial](docs/tutorial.md) walks through every feature on a
real IREE dump, with screenshots.

![A navigation view focused on a dispatch region, with its graph beside it](docs/images/graph.png)

## Install

Download `mlir-pass-lens.vsix` from the
[latest release](https://github.com/omernazir-10xe/mlir-pass-lens/releases/latest),
then in VS Code open the Extensions view, click its `…` menu and choose
_Install from VSIX…_, or run:

```sh
code --install-extension mlir-pass-lens.vsix
```

Needs VS Code 1.90 or later.

## Producing dumps

MLIR prints pass dumps to stderr, so send stderr to the file. These flags give
every pass in the order it ran, with locations (so _Next Pass_ / _Previous
Pass_ match ops by `loc(...)`) and without big constants. One file:

```sh
iree-compile model.mlir -o model.vmfb --mlir-print-ir-after-all --mlir-disable-threading --mlir-print-debuginfo --mlir-elide-elementsattrs-if-larger=16 2> dump.mlir
```

A folder, one file per pass (open it with _Open Dump Folder…_):

```sh
iree-compile model.mlir -o model.vmfb --mlir-print-ir-after-all --mlir-disable-threading --mlir-print-debuginfo --mlir-elide-elementsattrs-if-larger=16 --mlir-print-ir-tree-dir=out/ir
```

With `mlir-opt`, put the same flags after `input.mlir --pass-pipeline=...`.
_Show Dump Flags_ in the extension lists every flag and what it gives.

## Features

- **Open a dump**: _Open Dump File…_ or _Open Dump Folder…_ from the MLIR Pass
  Lens view, the Command Palette or the Explorer's right-click menu. _Close
  Dump_ unloads it and closes the tabs showing its dumps. _Open Recent Dump…_
  lists the last ten dumps. A dump still open when the window closes or
  reloads reopens with it, and so do its tabs, diffs, navigation views (without
  their undo history) and graphs. With nothing loaded,
  the view offers to open the MLIR file in the editor and links to _Show Dump
  Flags_, a short guide to the flags that make the best dumps.
- **Pass list**: one entry per pass run, Before and After paired, under a
  header with the dump's name, pass count and size (click it to reveal the
  file). Group flat, by scope, by phase, or by phase then scope.
  By scope keeps passes in the order they ran: passes on nested ops that ran
  between two passes on the outer op are grouped by op, so a nested pipeline
  reads as inner passes, outer pass, inner passes. Single files printed without
  module scope get their scopes rebuilt from the op each dump prints. Groups
  start collapsed. Unchanged passes are hidden unless you show them; the filter
  narrows by pass, class name or scope.
  _Save Pass As…_ (right-click, or the title bar of an open pass) writes a
  pass's IR to a file.
- **Phases**: for IREE dumps passes are grouped into compiler phases (input,
  global-optimization, dispatch-creation, …). Add your own rules with the
  `mlirPassLens.phaseProfiles` setting.
- **Compare**: _Diff with Previous_, _Diff Before / After_, _Compare Selected_
  (two entries), or _Select for Compare_ then _Compare with Selected_. The
  title-bar toggle strips locations so renumbered `loc(...)` don't show.
- **Navigation View** (title bar of a raw dump or any `.mlir` editor): turns
  the dump into a navigation view in its place, all IR shown and nothing
  marked yet. Hover a value and click _Focus_ to start from it; undo goes back
  to no focus. _Raw Dump_ in the view's title bar turns it back.
- **Navigate Value** (Ctrl+Alt+N in any `.mlir` editor): opens a view of the
  value under the cursor with its producers (▲, blue) and consumers (▼, orange),
  with all IR shown; _Collapse IR_ in the title bar folds the rest into gaps,
  _Show All IR_ unfolds them. Each badge shows the level, the fewest
  steps from the focus (`▲2`), and the colour fades with it. Expand one step at
  a time (Alt+Up / Alt+Down), collapse, _Focus Here_ (Enter), undo/redo (Ctrl+Z
  / Ctrl+Y), and F12 or Ctrl+click inside the view. Hover a result name for ▲ / ▼ Expand or
  Collapse, Focus, Trace and Hide, which sends the op to a gap until an
  expansion reaches it again. On the focus, the hover also opens the graph and
  shows producers or consumers up to a level: 1, 3, 5, All or a number you
  enter; farther ones collapse, with a trace that reaches past it.
  _Select_ in the hover, or Space for the op under the cursor, colours that
  op (●) and its direct producers and consumers instead, in the graph too.
  The focus stays, with a green outline, and nothing is expanded or moved;
  _Unselect_, or Space again, brings the focus's colours back.
  The scrollbar marks where the focus, its producers and consumers sit in the
  dump, in their colours, and the trace's ops in a lane of their own.
- **Regions**: walks never go into a region on their own, but they come out:
  from inside a `linalg.generic`, consumers lead through `linalg.yield` to the
  generic's result, and from inside a dispatch through
  `dispatch.tensor.store` (or `scf.forall`'s `parallel_insert_slice`) to the
  dispatch's result, then on to its users. To look inside a region op, hover
  its name and click _Open region_ (or right-click → _Open Region_): its body
  shows until _Close Region_ or undo. What carries the value through it is
  numbered on from the op's level: in a consumer at ▼1, from where the value
  comes in (▼1.1, ▼1.2, …); in a producer at ▲2, back from where the result
  leaves (▲2.1, ▲2.2, …). A region opened inside it adds a step (▼1.3.1).
  A loop's `scf.yield` counts with the argument it carries its value into.
  The rest of the body is left unmarked. Region arguments show the operand
  they stand for (`%in: f32 ← %3`); Ctrl+click the label to go to it.
  Inside a loop, an `iter_args` argument's producers are its initial value
  and the value `scf.yield` (or `affine.yield`) carries back from the
  previous iteration, and that value's consumers include the argument, so
  walks follow a loop-carried value around the body. In an `scf.while`,
  `scf.condition` passes its values to the `do` region's arguments (and out
  to the loop's results), and `scf.yield` carries its values back to the
  `before` region's arguments. In the graph such an edge starts at the
  terminator passing the value, when it is shown: with the loop open, the
  yield's leaves the loop's box at the bottom and comes back in at the
  argument.
- **Next Pass / Previous Pass** (← → in a navigation view's title bar):
  the same view on the neighbouring dump of the same op (or of the module
  holding it, or a function in it), skipping passes that changed nothing,
  focused on the matching op with as many levels shown. With
  `--mlir-print-debuginfo` ops match by their `loc(...)`, so renamed or
  moved ops are found; without, by op name and order. The status bar says
  how the focus was found; if nothing matches, you can open the dump without
  a focus. The new view takes the old one's place.
- **Trace to Focus**: shows every op on every path between a value and the
  focus, or when they aren't connected that way, their nearest common source or
  meeting point. Everything else loses its colour and fades, in the view and
  its graph, until _Clear Trace_ (or while another op is selected).
- **View as Graph** (title bar of a navigation view, or the Command Palette):
  draws what the view shows as a data-flow graph beside it,
  producers above, consumers below. **Open in Graph** (right-click in any
  `.mlir` editor or navigation view) focuses the op under the cursor and
  shows its graph; in a navigation view with no focus yet, the hover's
  _Graph_ link does the same. With a focus already, the graph opens beside
  the view; without one, or from a plain `.mlir` editor (which opens a view
  of the op first), it opens as a tab of its own in front of the view. It follows every change in
  the view, including undo and source edits, and closes with the view. Dashed
  edges bind a region argument to its operand, or lead a value out of its
  region to the owner's result; dotted edges lead a value into the region
  that captures it; dash-dotted edges carry data through a memref buffer
  (see below). After a change, nodes that moved glide to their new
  place and new ones fade in (up to 1,000 nodes, and not with reduced
  motion). Drag to pan, scroll to zoom. The selected node is green.
  At first that is the focus, and the other nodes have the navigation view's
  colours: producers blue, consumers orange and loop nodes purple, fading with
  each step from the focus, and related ops uncoloured. Click a node to select
  it: only its direct producers (blue) and consumers (orange) are coloured
  then, and the focus keeps a green outline, here and in the navigation view; if the
  navigation view is visible beside the graph, its cursor goes to the node;
  otherwise a panel below the graph shows the node's code and the alias
  definitions it uses. Click empty space to select the focus again and clear a trace,
  and the selected focus itself to switch between all its producers and
  consumers and only the direct ones. Double-click a node to make it the focus. Hover a
  node for its level (`▲2  Producer, 2 steps before the focus`), full text and types. The small arrow above a node expands or
  collapses its producers and the one below its consumers (hollow while
  expanded, as in the navigation view); they show on the selected node, on a node under the pointer or
  near its arrows, and on an open region's box while the pointer is inside it; right-click a node for
  Focus Here, Trace to Focus, Clear Trace, Hide, Open or Close Region, and on the focus
  Levels. An op with a region carries a › chevron; clicking it opens the region as a
  box around the op's body, with a strip under its header naming each
  argument beside the line that carries its value in (one line per value,
  splitting below the strip to each use; unused arguments dimmed; click a
  name to select it), and values leaving through the bottom, each result
  from the one point its terminator hands it out at. A value a terminator
  passes two ways (`scf.yield %next` out to the loop's result and back
  round the loop, `scf.condition`'s value into the `do` region or out) leaves
  it as one line, named beside it, and splits at a dot. An op with several
  regions shows each as a section of its own inside the box, named and with
  its own arguments' strip: an `scf.while`'s `before` above its `do`, an
  `scf.if`'s `then` and `else`. Its ⌄ chevron closes it. Ctrl+Z / Ctrl+Y in the graph undo and
  redo the view. The
  _Export Graph_ button in the graph's title bar saves the whole graph as SVG
  or PNG, or copies it as PNG, each in light or dark colours whatever the
  theme, or transparent: the current theme's colours without a background. The
  PNG is at twice the size, less for a graph too large for one image.
  Above 1,000 nodes the graph asks before drawing, since laying it out takes
  a few seconds; a graph too large to show whole opens around the focus.

## Data through memory

After bufferization, data flows through memref buffers as well as SSA
values. Navigation follows both: an op reading a buffer has the op that last
wrote it before it (in the text) among its producers, and a writer has the
ops reading its writes among its consumers, even without results. A buffer
is a memref value together with its views (`memref.subview`, casts,
`assume_alignment`, `expand_shape`/`collapse_shape`, …) and the loop
arguments bound to it; parts of one buffer are not told apart. Writes are
`outs(...)` operands (also read, as a matmul accumulates) and the
destinations of `memref.store`, `memref.copy`, `vector.transfer_write`,
`vector.store` and the like; other uses read. A write inside a loop counts as
the loop's, seen from beside it. The hover on an op names the buffers; the
graph draws these edges dash-dotted. Turn it off with
`mlirPassLens.navigation.memoryFlow`.

## Settings

`mlirPassLens.showUnchangedPasses`, `passListGrouping`, `phaseProfiles`,
`navigation.openBeside`, `navigation.memoryFlow`, `trace.skipTrivialSources`, `diff.stripLocations`.

## Runtime dependency

The graph view lays out its graph with [elkjs](https://github.com/kieler/elkjs)
(the Eclipse Layout Kernel, EPL-2.0). On real dumps it lays out about 1,000
nodes in about a second, as fast as dagre or faster, and unlike dagre it
handles nested graphs well, which region bodies need. It is bundled
into the graph webview's script (about 1.5 MB) and loaded only when a graph
opens, never when the extension activates.

## Issues

Report bugs and ask for features in [Issues](https://github.com/omernazir-10xe/mlir-pass-lens/issues).

## License

Apache License 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE). The graph
view bundles elkjs under the Eclipse Public License 2.0; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
