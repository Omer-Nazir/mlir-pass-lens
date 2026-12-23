# MLIR Pass Lens

Read MLIR pass dumps in VS Code: see the passes in the order they ran, compare
any two, and follow a value through its producers and consumers. Works on plain
text from `mlir-opt`, IREE, Triton, torch-mlir and the like; no MLIR toolchain
needed.

This README is an overview. Two documents go further:

- The [tutorial](docs/tutorial.md) walks through the features step by step on
  a real IREE dump, with screenshots. Start here if you are new.
- The [user guide](docs/user-guide.md) describes every feature in full, and
  what each symbol, colour and line style means. Look things up there.

![The Passes view, a navigation view focused on a dispatch region, and its graph](docs/images/overview.png)

## Install

In VS Code, open the Extensions view and search for _MLIR Pass Lens_, or run:

```sh
code --install-extension OmerNazir.mlir-pass-lens
```

Needs VS Code 1.90 or later.

Each [release](https://github.com/Omer-Nazir/mlir-pass-lens/releases/latest)
also has `mlir-pass-lens.vsix` attached, and `npm run package` builds one from
source. To install a `.vsix`, click the Extensions view's `…` menu and choose
_Install from VSIX…_, or run:

```sh
code --install-extension mlir-pass-lens.vsix
```

## Make a dump

MLIR prints dumps to stderr, so send stderr to a file:

```sh
iree-compile model.mlir -o model.vmfb --mlir-print-ir-after-all --mlir-disable-threading --mlir-print-debuginfo --mlir-elide-elementsattrs-if-larger=16 2> dump.mlir
```

To get one file per pass instead, add `--mlir-print-ir-tree-dir=out/ir` and
open the folder with _Open Dump Folder…_. With `mlir-opt`, put the same flags
after `input.mlir --pass-pipeline=...`. Run _Show Dump Flags_ to see what each
flag does.

## Features

### Open a dump

- Use _Open Dump File…_ or _Open Dump Folder…_ from the MLIR Pass Lens view,
  the Command Palette, or the Explorer's right-click menu.
- A dump already open in the editor loads with _Open as Dump File_
  (right-click). With no dump loaded, the pass list offers _Open Current File_
  for the `.mlir` file in the editor.
- _Open Recent Dump…_ lists the last ten dumps.
- Several dumps can be open at once, files and folders alike. Each has a
  header row; with more than one, the headers hold _Reload_ and _Close Dump_.
- While a dump loads, a bar and a spinner on the pass list show it.
- Open dumps and their tabs come back when you reload the window.

More in the user guide: [Open a dump](docs/guide/open.md).

### Pass list

- One entry per pass. Click it to open its IR after the pass; right-click for
  _Open Before_ (when the dump has it), _Reveal in File_ and _Save Pass As…_.
- _Group By…_ groups the list flat, by scope, by phase, or by phase then scope.
- IREE dumps are split into compiler phases. Add your own with
  `mlirPassLens.phaseProfiles`.
- Passes that changed nothing are hidden; _Show Unchanged Passes_ shows them,
  dimmed. _Filter_ finds passes by name or scope.

### Compare passes

- _Diff with Previous_, _Diff Before / After_, or _Compare Selected_ for any
  two passes, also from two dumps. For two passes far apart, use _Select for
  Compare_ on one and _Compare with Selected_ on the other.
- _Strip Locations_ (title bar) hides `loc(...)` and `#loc` lines, so
  renumbered locations don't show up as changes. It is on by default.

More in the user guide: [Pass list and diffs](docs/guide/pass-list.md).

### Follow a value

- Put the cursor on a value or an op and press **Ctrl+Alt+N** (_Navigate
  Value_). A navigation view opens with the focus (◆, green), its producers
  (▲, blue) and consumers (▼, orange). _Navigation View_ (title bar) opens one
  with no focus yet; _Raw Dump_ goes back to the dump.
- A badge like `▲2` shows how many steps an op is from the focus. Click a
  badge to expand or collapse that way.
- Expand one step at a time, collapse, or, from the focus's hover, show 1, 3,
  5, all or any number of levels. _Expand This Operand_ follows one operand;
  _Collapse This Operand_ takes it back.
- _Collapse IR_ hides everything else; _Show All IR_ brings it back.
- _Hide Locations_ (title bar) hides every `loc(...)` and folds the `#loc` lines,
  in all navigation views. An op's hover then shows its location. The text is
  still there, so copy and search include it.
- Hover a value for more actions: Focus, Trace, Hide, Probe. They are also in
  the right-click menu, under _MLIR Pass Lens_, with _Open in New View_,
  _Reset View_ and _Reveal in Source_.
- _Show Hidden Nodes_ (right-click, or the eye in the graph's title bar) shows,
  faded, the ops you hid where the view would otherwise show them, in the view
  and its graph. Hover or right-click one to _Unhide_ it; _Unhide All_ brings
  them all back. _Hide Hidden Nodes_ puts them away again, as does a window
  reload.
- The scrollbar marks where the focus, producers and consumers are.
- The status bar names the focus op; click it for the view's actions.

### Trace

- _Trace to Focus_ shows every op on the paths between a value and the focus.
- If they are not connected, it shows where they meet or where they both come
  from. _Next Connection_ goes to the next nearest; _Clear Trace_ ends it.

### Regions and loops

- Walks do not go into a region by themselves, but they come out of it (for
  example from a `linalg.generic` body to its result).
- Hover a region op and click _Open region_ to look inside; _Close region_
  closes it.
- Loop values are followed around the loop: through `iter_args` and
  `scf.yield`, and through `scf.while`'s `scf.condition`.

More in the user guide: [Navigation view](docs/guide/navigation-view.md).

### Step through passes

- **←** / **→** (_Previous Pass_ / _Next Pass_) in the title bar of the view or
  its graph open the same view on the previous or next pass that changed
  something. An open graph goes along.
- Ops are matched by `loc(...)` when the dump has locations, otherwise by name
  and order. An op merged with others has all their locations, `loc(fused[...])`:
  stepping back from it shows every op it was made of.
- When a pass made several ops of the focus, all of them are shown as its
  co-focus, marked with a white bar in the editor and a white outline in the
  graph (black in light themes). The other ops turn grey. The focus is the one
  whose result is used by the rest of the IR.

More in the user guide: [Step through passes](docs/guide/follow-a-value.md#step-through-passes).

### Graph

- _View as Graph_ draws the navigation view as a data-flow graph beside it.
  _Open in Graph_ (right-click) does the same for the op under the cursor.
- With no focus, or from a plain `.mlir` file, _View as Graph_ draws each
  function's ops, with the loops and other regions in it closed. Middle-click
  an op to focus it.
- Arrows above and below a node, shown as the pointer comes near, expand or
  collapse its producers and consumers.
- Right-click an op and _Pin_ it to keep it in the graph while you move the
  focus, collapse or close regions. _Unpin All_ (right-click empty space) lets
  them all go.
- _Add Tag…_ (right-click) writes a note on a node, shown under its label;
  _Edit Tags…_ changes or removes them. Hover the node to read them all.
- _Collapse Sub-Regions_ and _Expand Sub-Regions_ (right-click an op or empty
  space in its box) close or open the regions directly inside the op; their
  _All_ versions go to any depth. Outside every box, _Collapse Regions_ and
  _Expand Regions_ do the same for the whole graph.
- _Show Whole Graph_ (title bar) adds the rest of the IR around the focus,
  brings back hidden ops, and opens no region it doesn't need to. _Show Only
  Focus_ (right-click empty space) leaves just the focus.
- _Show Only Producers and Consumers_ (title bar, or right-click empty space)
  leaves the focus, its producers and consumers (also around loops), its
  co-focus and pinned ops. _Show Only This Node_ (right-click a node) focuses
  it and leaves just it.
- _Unfocus_ (right-click) drops the focus and keeps what is shown.
- The graph keeps up with the view, including undo.
- Click a node to see its code: the navigation view goes to it. Double-click to
  _Probe_ it, which colors what feeds it and what it feeds, middle-click to focus
  it, right-click for more.
- Double-click a line to see what it links: it and its ends stand out and the
  rest fades. Double-click more lines to add them, or a picked one again to let
  it go. Hover a picked line for a box that names its producer, value and
  consumers. Escape or a click on empty space brings the colors back.
- Ctrl+click (Cmd+click on macOS) marks several nodes; right-click one of them to
  hide, pin or unpin them all at once.
- Without the navigation view beside it, the node's code shows below the
  graph, colored as the editor colors MLIR when an MLIR language extension
  (such as LLVM's) is installed. Region arguments have the navigation view's
  hints there (`%in: f32 ← %3`), and _Wrap_ wraps long lines.
- An op that wraps another by name is labelled by that name:
  `%1 = torch.operator "onnx.Relu"(%0)` shows as `%1 = "onnx.Relu"`.
  `mlirPassLens.graph.quotedNameOps` lists these ops: add your own, or set one
  to `null` to label it by its own name again.
- One line leaves an op for each of its results, named if it has several, and
  branches to its uses at dots.
- Click › on an op to open its region inside the graph, and the chevron on its
  box to close it. An open `scf.for` shows how its start, step and end set the
  loop variable; click one for the value it is set to.
- A shown region argument sits on the box of its region's op, which shows where
  it belongs, even when that op isn't in the view.
- Lines into and out of a region are solid, as data flow anywhere is. Only a
  value a loop carries to its next iteration is dashed: from `scf.yield` back
  to the loop's argument, or from `scf.condition` into `do`. It ends in an
  arrowhead where it meets the argument's line. From `scf.yield` it stays in the
  loop's box: it goes up inside and meets the argument's line at a dot under
  the strip, before that line branches to the argument's uses. In an
  `scf.while` it comes up into `before` from below to do so.
- On an op written with `ins(…)` or `outs(…)`, such as `linalg.generic` or
  `linalg.matmul`, the `ins` lines end left of a short tick on its top edge and
  the `outs` lines right of it. Open, the tick stays on its top edge and the
  lines come straight down to their arguments. Its tooltip names both groups.
  `mlirPassLens.graph.insAndOuts` sets how fixed those places are: in operand
  order, in each group in the order that crosses fewest lines (the default), or
  anywhere, with no tick.
- Drag to move around, scroll to zoom. _Center on Focus_ and _Center on Graph_
  (right-click empty space) bring you back.
- _Export Graph_ (title bar) saves it as SVG or PNG, or copies it as PNG, on a
  transparent, light or dark background.

More in the user guide: [Graph view](docs/guide/graph.md).

### Data through memory

After bufferization, data also flows through memref buffers. Navigation
follows it: an op that modifies a memref is its producer from there on, until
another op modifies it. Views, loop arguments and bindings that name the same
buffer count as one memref, and a loop or an `scf.if` modifies what the ops in
it do. Some of it is assumed, as the text doesn't say: a call, or an unknown op
without results, modifies every memref it is given, and two function arguments
are never the same buffer.

The hover on a memref says which op last modified it, with a link to its line.
When that op used another name for it, the line also ends in a label such as
`← %m as %s at line 12`.

In the graph:

- An op that modifies a memref has an orange arrowhead at the end of the
  memref's line into it, and another at its bottom pointing out, where a short
  dotted orange line leaves it. The memref's line goes on from there.
- A dotted orange line into the side of another line is a change made under
  another name for the same buffer.
- A memref modified in an open region leaves through its bottom as a solid
  line, as any value leaving a region. A dashed line back to the top of a loop
  is what the loop reads from the iteration before: it ends in an arrowhead
  where it meets the memref's line into the loop.

Turn this off with `mlirPassLens.navigation.memoryFlow`; views opened after
that follow only SSA values.

More in the user guide: [Memory flow](docs/guide/follow-a-value.md#memory-flow).

## Keys

Ctrl+Alt+N works in any `.mlir` editor; the rest work in a navigation view,
and undo and redo in its graph too. On macOS, use Cmd+Alt+N, Cmd+Z and
Cmd+Shift+Z.

| Key                             | Action                         |
| ------------------------------- | ------------------------------ |
| Ctrl+Alt+N                      | Follow the value at the cursor |
| Alt+Up / Alt+Down               | Expand producers / consumers   |
| Alt+Shift+Up / Down             | Collapse producers / consumers |
| Enter                           | Make this op the focus         |
| Alt+Enter                       | Open in a new view             |
| Space                           | Probe the op, or clear it      |
| F12 or Ctrl+click               | Go to definition               |
| Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z | Undo / redo                    |

## Settings

| Setting                                 | Default   | What it does                                                            |
| --------------------------------------- | --------- | ----------------------------------------------------------------------- |
| `mlirPassLens.passListGrouping`         | `auto`    | How the pass list is grouped; `auto` uses phases when a profile applies |
| `mlirPassLens.showUnchangedPasses`      | `false`   | Show passes that changed nothing, dimmed                                |
| `mlirPassLens.phaseProfiles`            | `[]`      | Your own phase rules; one named as a built-in one replaces it           |
| `mlirPassLens.diff.stripLocations`      | `true`    | Hide `loc(...)` and `#loc` lines in diffs                               |
| `mlirPassLens.navigation.openBeside`    | `false`   | Open navigation views beside the source                                 |
| `mlirPassLens.navigation.memoryFlow`    | `true`    | Follow data through memref buffers, in views opened later               |
| `mlirPassLens.navigation.hideLocations` | `false`   | Hide `loc(...)` and `#loc` lines in navigation views                    |
| `mlirPassLens.trace.skipTrivialSources` | `true`    | Ignore constants and function arguments as common sources               |
| `mlirPassLens.graph.quotedNameOps`      | five ops  | Ops the graph labels by the name they wrap                              |
| `mlirPassLens.graph.insAndOuts`         | `grouped` | Where the lines into an op with `ins` and `outs` end                    |

The _Strip Locations_ and _Hide Locations_ buttons change their settings too.

More in the user guide: [Reference](docs/guide/reference.md).

## Runtime dependency

The graph uses [elkjs](https://github.com/kieler/elkjs) for layout. It lays
out about 1,000 nodes in a second and handles nested graphs (region bodies)
well. It is only loaded when a graph opens.

## Issues

Report bugs and ask for features in [Issues](https://github.com/Omer-Nazir/mlir-pass-lens/issues).

## Acknowledgements

The pass list was inspired by [IREE Explorer](https://github.com/angeryrohan/iree-explorer)
by Rohan Singh: grouping passes by phase and hiding the ones that changed nothing.
The built-in IREE phase rules are adapted from it.

## License

Apache License 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE). The graph
view bundles elkjs under the Eclipse Public License 2.0; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
