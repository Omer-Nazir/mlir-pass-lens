# Changelog

All notable changes to MLIR Pass Lens are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The graph draws groups of ops. A closed group is one node, unfilled with a
  gray dashed outline and its name and op count in gray italics, coloured as
  its focus, probed or traced op would be; its tooltip lists its ops. An open
  group draws its ops in a gray dashed box named at the top. The chevron
  opens and closes a group, one undo step each; a click on a closed group
  probes it and shows its first op in the navigation view. Exports show
  groups as the screen does
  ([#143](https://github.com/omernazir-10xe/mlir-pass-lens/issues/143)).
- Group menus in the graph: Ctrl+click several nodes and choose _Group N
  Nodes…_, which asks for a name (empty means the last op's label, Escape
  cancels) and, when the ops would make a cycle, offers to add the ops
  between them. A group's menu has _Rename Group…_, _Ungroup_, _Hide_ and
  _Pin_
  ([#144](https://github.com/omernazir-10xe/mlir-pass-lens/issues/144)).
- Double-click several lines in the graph to pick them all; double-click a
  picked line again to let go of it alone. The box shows for the picked line
  under the pointer
  ([#128](https://github.com/omernazir-10xe/mlir-pass-lens/issues/128)).
- A setting, `mlirPassLens.graph.insAndOuts`, for where the lines into an op
  with `ins` and `outs` end. By default each group's lines come in the order
  that crosses fewest lines, not operand order; `ordered` keeps operand order,
  and `free` drops the tick and lets the lines end anywhere
  ([#125](https://github.com/omernazir-10xe/mlir-pass-lens/issues/125)).
- Walks follow a loop-carried value around the loop: an `iter_args`
  argument's producers are its initial value and the matching `scf.yield`
  operand from the previous iteration, that operand's consumers include the
  argument, and the graph draws the edge
  ([#3](https://github.com/omernazir-10xe/mlir-pass-lens/issues/3)).
- _Open in Graph_ in the right-click menu of any `.mlir` editor or
  navigation view: focuses the op under the cursor and shows its graph. In a
  navigation view with no focus, the hover offers it as _Graph_. Without a
  focus before, the graph opens as a tab of its own, not beside the view
  ([#16](https://github.com/omernazir-10xe/mlir-pass-lens/issues/16)).
- _Probe_ in the navigation view's hover and right-click menu, or Space for
  the op under the cursor: colours the op's direct producers and consumers
  without changing the focus, which keeps a green outline, or what is shown.
  _Clear Probe_, or Space again, goes back. The view and its graph share the
  probe
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49),
  [#84](https://github.com/omernazir-10xe/mlir-pass-lens/issues/84)).
- _Clear Trace_ in the right-click menu of a traced node in the graph; a
  click on empty space clears the trace too
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49)).
- The focus's hover has a _Graph_ link
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49)).
- The code shown below the graph is colored the way the editor colors MLIR:
  with the grammar of the installed MLIR language extension and the token
  colors of the active theme and `editor.tokenColorCustomizations`. A theme
  whose files the extension cannot read (in a remote window) is colored as
  VS Code's default theme of its kind
  ([#53](https://github.com/omernazir-10xe/mlir-pass-lens/issues/53)).
- In the graph, an open `scf.for` names the lines of its start, step and end,
  and joins them into the loop's variable, now a node in the box. Each loop
  has its own lines: before, an outer loop's line was left out when a loop
  inside it used the same value
  ([#55](https://github.com/omernazir-10xe/mlir-pass-lens/issues/55)).
- In the graph, a loop's `start`, `step` and `end` are clickable: each stands
  for the value it is set to, so a click there does what it does on that value's
  node, and it takes the node's colour. Hovering one says which value it is
  ([#81](https://github.com/omernazir-10xe/mlir-pass-lens/issues/81)).
- _View as Graph_ works without a focus: it draws the ops of each function,
  with the regions in them closed. It is also in the title bar of a raw
  `.mlir` editor, next to _Navigation View_, and opens the two side by side
  ([#64](https://github.com/omernazir-10xe/mlir-pass-lens/issues/64)).
- _Pin_ in the graph's right-click menu keeps an op shown, whatever happens to
  the focus, levels, regions and expansions, until _Unpin_, _Hide_ or _Reset
  View_. Only the op itself stays, with a pin in its node
  ([#66](https://github.com/omernazir-10xe/mlir-pass-lens/issues/66)).
- _Show Whole Graph_, in the graph's title bar and in the right-click menu of
  its empty space, adds the rest of the IR around what is shown. Open regions
  stay open, the ones around what was shown open, and the others are closed
  ([#66](https://github.com/omernazir-10xe/mlir-pass-lens/issues/66)).
- _Unfocus_ drops the focus, from the right-click menu of the graph or the
  navigation view. What is shown stays as it is
  ([#66](https://github.com/omernazir-10xe/mlir-pass-lens/issues/66)).
- _Collapse Sub-Regions_ and _Expand Sub-Regions_, in the right-click menu of
  an op in the graph and of the empty space in its box, close or open the
  regions directly inside the op. _Collapse All Sub-Regions_ and _Expand All
  Sub-Regions_ do so at any depth. Outside every box, _Collapse Regions_,
  _Expand Regions_ and their _All_ versions do so for the whole graph
  ([#71](https://github.com/omernazir-10xe/mlir-pass-lens/issues/71)).
- _Previous Pass_ and _Next Pass_ (← →) in the graph's title bar. The graph
  stays open and shows the pass stepped to, also after a step in the navigation
  view, which closed it before. A whole graph stays whole
  ([#93](https://github.com/omernazir-10xe/mlir-pass-lens/issues/93)).
- _Show Only Focus_, in the right-click menu of the graph's empty space,
  collapses everything but the focus and pinned ops. A graph too large to
  draw offers it too
  ([#66](https://github.com/omernazir-10xe/mlir-pass-lens/issues/66)).
- _Next Pass_ and _Previous Pass_ follow the focus through fused locations. Back
  from an op a pass made of several (`loc(fused[...])`), every one of them is
  shown and marked; forward from one of them, the focus goes to the op they
  were merged into
  ([#96](https://github.com/omernazir-10xe/mlir-pass-lens/issues/96)).
- _Hide Locations_ and _Show Locations_ in the navigation view's title bar hide
  and show every `loc(...)` and the `#loc` lines, in all navigation views
  (setting `mlirPassLens.navigation.hideLocations`, off by default). While they
  are hidden, an op's hover shows its location
  ([#97](https://github.com/omernazir-10xe/mlir-pass-lens/issues/97)).
- The graph shows which ops modify a memref: two dotted orange lines, one out
  of the op and one round it, join where the memref's line goes on. A change
  made under another name of the buffer is an orange line into the line of the
  name used. A memref modified in an open region leaves through its bottom, and
  goes round to the next iteration if the loop reads it first. The color is
  `mlirPassLens.modifiedLine`
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- The hover on a memref says which op last modified it, with a link to its
  line. An op using a memref that was last modified under another name ends in
  an orange label: `← %m as %s at line 12`. Its color is
  `mlirPassLens.modifiedLabel`
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- While a dump loads, the pass list shows a progress bar, and after half a second
  a notification names the file or folder. Both stay until the passes are listed
  ([#95](https://github.com/omernazir-10xe/mlir-pass-lens/issues/95)).
- Several dump files and folders can be open in the pass list at once. Each has a
  header with its passes below it, and _Reload_ and _Close Dump_ on the header act
  on that one. Opening another dump no longer replaces the first; the pass list's
  `…` menu has _Open Dump File…_, _Open Dump Folder…_ and _Open Recent Dump…_ for it.
  _Compare Selected_ also works on passes of two dumps
  ([#79](https://github.com/omernazir-10xe/mlir-pass-lens/issues/79)).
- Ctrl+click (Cmd+click on macOS) in the graph marks several nodes. The
  right-click menu of a marked one hides, pins or unpins them all in one step:
  _Hide 3 Nodes_
  ([#74](https://github.com/omernazir-10xe/mlir-pass-lens/issues/74)).
- _Center on Focus_ and _Center on Graph_, in the right-click menu of the graph's
  empty space, bring back the focus or the whole graph after panning or zooming
  ([#68](https://github.com/omernazir-10xe/mlir-pass-lens/issues/68)).
- The code shown below the graph has the navigation view's hints on region
  arguments: `%in: f32 ← %x`. They are not part of copied code, and follow the
  `editor.inlayHints.enabled` setting
  ([#86](https://github.com/omernazir-10xe/mlir-pass-lens/issues/86)).
- _Wrap_, above the code shown below the graph, wraps its long lines. It is off
  until clicked, and the graph's tab remembers it
  ([#86](https://github.com/omernazir-10xe/mlir-pass-lens/issues/86)).
- The graph labels an op that wraps another by name with that name:
  `%1 = torch.operator "onnx.Relu"(%0)` shows as `%1 = "onnx.Relu"`, in the
  generic form too. `torch.operator`, `emitc.call_opaque`,
  `llvm.call_intrinsic`, `pdl.operation` and `pdl_interp.create_operation` are
  built in; `mlirPassLens.graph.quotedNameOps` adds more, and turns one off
  when set to `null`
  ([#100](https://github.com/omernazir-10xe/mlir-pass-lens/issues/100)).
- Tags on graph nodes: _Add Tag…_ and _Edit Tags…_ in a node's right-click
  menu. A tagged node shows its tags on a second, smaller line under its
  label, as many as fit, then `+N`; its tooltip lists them all. Only you
  write tags, and the view keeps them like pins
  ([#78](https://github.com/omernazir-10xe/mlir-pass-lens/issues/78)).
- Double-click a line in the graph to see what it links: the line and the
  nodes at its ends stand out and the rest fades. Hovering the picked line
  opens a box that names the producer, the value and each consumer. On a line
  that splits, the shared part picks every branch, and a branch itself and the
  shared part. A click on empty space or Escape lets go of it; a click on a
  line no longer counts as empty space. Exports show the picked line
  ([#88](https://github.com/omernazir-10xe/mlir-pass-lens/issues/88)).
- In the graph, an op written with `ins(…)` or `outs(…)` has its `ins`
  lines end on the left of its top edge and its `outs` lines on the right,
  with a short tick between them; operands in neither group end past a
  second tick. Open, the tick stays on its top edge and the lines come
  straight down to their arguments. A value in both
  groups has one line, which forks just above the op. The op's tooltip
  names its `ins` and `outs`
  ([#85](https://github.com/omernazir-10xe/mlir-pass-lens/issues/85)).

### Changed

- A node marked with Ctrl+click in the graph gets a solid outline against its
  border, rounded at the corners as the box is, in place of a dashed one a few
  pixels away; so do a marked argument in a region's strip and a loop's start,
  step and end. An exported image shows the marks too
  ([#119](https://github.com/omernazir-10xe/mlir-pass-lens/issues/119)).
- In the graph, only the values a loop carries to its next iteration are
  dashed, and they end in an arrowhead where they meet the argument's line.
  Operands into a region's arguments and values leaving a region as results
  are solid
  ([#118](https://github.com/omernazir-10xe/mlir-pass-lens/issues/118)).
- In the graph, a memref's line into an op that modifies it ends in an orange
  arrowhead, and the change leaves the op's bottom with an orange arrowhead
  pointing out. The dotted line round the op and its two dots are gone, and so
  is the room beside the op they took
  ([#131](https://github.com/omernazir-10xe/mlir-pass-lens/issues/131)).
- In the graph, an op that modifies a memref is laid out as any other op: its
  lines in come in the order that crosses fewest lines, not operand order, and
  the room kept above and below it is gone. Its change still leaves on a line
  of its own, which need not line up with the memref's line in. An op with
  `ins` and `outs` follows `mlirPassLens.graph.insAndOuts`. A memref modified
  in an open region now leaves it as a solid line, and the dashed line of a
  change the loop's next iteration reads ends in an arrowhead where it meets
  the memref's line, as other lines at a loop do since #118
  ([#132](https://github.com/omernazir-10xe/mlir-pass-lens/issues/132)).
- In the graph, the line an open `scf.for` carries to its next iteration stays
  inside the loop's box. It goes up inside and meets the argument's line at a
  dot under the strip, before that line branches to its uses, instead of
  leaving through the box's bottom and coming back in at its top
  ([#130](https://github.com/omernazir-10xe/mlir-pass-lens/issues/130)).
- In the graph, the line an open `scf.while` carries from `scf.yield` back to
  an argument of `before` comes up into `before` from below and meets the
  argument's line at a dot under the strip, before that line branches to its
  uses, as in an `scf.for`. It used to end at `before`'s top
  ([#145](https://github.com/omernazir-10xe/mlir-pass-lens/issues/145)).
- While there is a trace, everything off it loses its colour and fades, in the
  navigation view and the graph. The outline around traced ops is gone; the
  scrollbar still marks them. Probing an op shows that op's colours instead
  until the probe is cleared
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49)).
- A _Levels_ choice on the focus shows exactly that many levels that way:
  farther producers or consumers collapse. Before, it only expanded
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49)).
- _Open in Graph_ on the focus keeps the view's trace
  ([#49](https://github.com/omernazir-10xe/mlir-pass-lens/issues/49)).
- The graph's _Export SVG…_ and _Export PNG…_ buttons are one _Export Graph_
  menu: save as SVG, save as PNG or copy as PNG, each transparent, light or
  dark, whatever the current theme
  ([#35](https://github.com/omernazir-10xe/mlir-pass-lens/issues/35)).
- A node that is both a producer and a consumer of the focus, because a loop
  carries a value around through it, is a loop node: badge `↻` in purple, at
  the nearer of its two levels, marked in purple in the scrollbar. Clicking
  the badge expands both ways (or collapses both once both are expanded),
  and the hover gives the level each way. Before, the first walk to reach
  it decided, so it showed only as a producer
  ([#8](https://github.com/omernazir-10xe/mlir-pass-lens/issues/8)).
- In the graph, an open op with several regions shows each as a section of
  its own, named and with its own arguments: an `scf.while`'s `before` above
  its `do`, an `scf.if`'s `then` and `else`.
- In the graph, a loop-carried value's edge into its argument starts at the
  terminator passing it (`scf.yield`, or `scf.condition` into an
  `scf.while`'s `do` region) when that is shown.
- In the graph, a terminator's exit and the lines to its users meet at one
  point on the region box's bottom, instead of leaving from separate points.
- In the graph, a value a terminator passes two ways (out to the loop's
  result, and back round the loop or on into an `scf.while`'s `do` region)
  leaves it as one line, named beside it, and splits at a dot: the lines out
  of a terminator are as many as the values it passes.
- Region argument labels (`%in: f32 ← %3`) are inlay hints now: Ctrl+click
  on one goes to the operand, revealing it if hidden
  ([#4](https://github.com/omernazir-10xe/mlir-pass-lens/issues/4)). They
  follow the `editor.inlayHints.enabled` setting.
- The badge at the end of a chain is a hollow triangle with a bar across its
  tip, matching the other producer and consumer badges, instead of `⊤` or `⊥`
  ([#27](https://github.com/omernazir-10xe/mlir-pass-lens/issues/27)).
- Related ops (badge `◇`), which no data connects to the focus, are grey in
  the navigation view instead of purple, as they are neutral in the graph.
  The `mlirPassLens.relatedBackground` and `mlirPassLens.relatedForeground`
  theme colours still set them
  ([#29](https://github.com/omernazir-10xe/mlir-pass-lens/issues/29)).
- The graph has the navigation view's colours: every producer, consumer and
  loop node of the focus, fading with its level, where only the direct
  producers and consumers were coloured. While another node is probed, only its
  direct ones are, and the focus keeps a green outline
  ([#37](https://github.com/omernazir-10xe/mlir-pass-lens/issues/37)).
- A node's tooltip in the graph starts with its navigation view badge and what
  it means: `▲2  Producer, 2 steps before the focus`
  ([#39](https://github.com/omernazir-10xe/mlir-pass-lens/issues/39)).
- An op that modifies a memref is its producer from there on. Levels follow the
  chain: after `memref.store`, a load's producer is the store, and the
  `memref.alloc` is one level further. Before, the load had both at level 1
  and missed any store before the last
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- _Expand This Operand_ on a memref also shows the op that last modified it
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- In the graph, a value used several times inside an open region goes to it as
  one line, not one for each use
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- _Close Dump_ also closes the navigation views made from the dump
  ([#79](https://github.com/omernazir-10xe/mlir-pass-lens/issues/79)).
- The breadcrumbs of a pass's IR start with the dump it is from
  ([#79](https://github.com/omernazir-10xe/mlir-pass-lens/issues/79)).
- In the graph, one line leaves an op for each of its results, with the
  result's name (`%r#0`, `%r#1`) when it has several. A value used more than once
  branches off that line, with a dot where it parts. Before, each use had a line
  of its own from the op
  ([#67](https://github.com/omernazir-10xe/mlir-pass-lens/issues/67)).
- In the graph, a region argument is on the box of the op that owns its region,
  such as `func.func` or `scf.for`, also when that op isn't shown or its region
  isn't open. Before, the argument was a loose node. Arguments on a box have
  arrows that expand their producers and consumers
  ([#72](https://github.com/omernazir-10xe/mlir-pass-lens/issues/72)).
- In the graph, a click on a node only shows its code. Before, it also colored
  the node's direct producers and consumers: a double-click does that now. A
  middle-click makes the node the focus. Double-clicking the focus switches
  between its direct producers and consumers and all of them. Clicking empty
  space brings the focus's colors back, but not inside the box of the colored op
  ([#43](https://github.com/omernazir-10xe/mlir-pass-lens/issues/43),
  [#84](https://github.com/omernazir-10xe/mlir-pass-lens/issues/84)).

### Fixed

- A graph command run right after a change made from the graph, such as Ctrl+Z
  twice or Show Whole Graph after an undo, no longer does nothing now and then.
  The change moves the keyboard to the navigation view to update its folds and
  back, and the next command came before VS Code had the graph active again
  ([#160](https://github.com/omernazir-10xe/mlir-pass-lens/issues/160)).
- After a window reload, a navigation view keeps the folds and cursor VS Code
  brings back. It used to take them for lost a moment later and make every fold
  again, which opened them for a moment and could move the cursor. A gap at the
  end of the view no longer counts the empty line after the dump's last
  newline, which VS Code can't fold, so its summary no longer counts one line
  too many ([#158](https://github.com/omernazir-10xe/mlir-pass-lens/issues/158)).
- In the graph, a memref's orange line no longer runs on top of a gray line
  that leaves the same op along the same route. The two are drawn as one gray
  line down to an orange dot, where the orange line leaves it
  ([#112](https://github.com/omernazir-10xe/mlir-pass-lens/issues/112)).
- Data through memory is followed where it was missed: out of a loop or
  `scf.if` and round to the next iteration, into each branch from before the
  `scf.if`, through `arith.select` and two subspans of one binding, and out of
  a `linalg` body. `iree_codegen.store_to_buffer`, `affine.store`, calls and
  unknown ops without results count as modifying their memrefs
  ([#56](https://github.com/omernazir-10xe/mlir-pass-lens/issues/56)).
- The navigation view no longer scrolls by itself a moment after _Show All IR_
  ([#97](https://github.com/omernazir-10xe/mlir-pass-lens/issues/97)).
- _Next Pass_ and _Previous Pass_ show every op a pass made of the focus, not
  just one of them, marked with a white bar in the editor and a white outline in
  the graph, black in light themes (theme colour `mlirPassLens.groupMark`).
  The other ops turn grey. The focus goes to the op whose result is used outside
  the group, and the status bar says how many ops there are. Ops with
  `loc(unknown)` no longer count as being at the same location
  ([#83](https://github.com/omernazir-10xe/mlir-pass-lens/issues/83)).
- In the graph, the names under an open region op's header no longer overlap:
  in some loops an argument's name was drawn over `start`, `step` or `end`
  ([#75](https://github.com/omernazir-10xe/mlir-pass-lens/issues/75)).
- In the graph, an open region names only the arguments with a line to or from
  them, and the focus or pinned ones. Before, it named those nothing uses too,
  some of them outside its box
  ([#91](https://github.com/omernazir-10xe/mlir-pass-lens/issues/91)).
- A pass whose C++ class name has spaces in it, such as one in an
  `(anonymous namespace)`, is listed by its name and in its phase instead of
  as _Unknown pass_
  ([#76](https://github.com/omernazir-10xe/mlir-pass-lens/issues/76)).
- In the graph, a closed region around the focus has its › chevron, so it can
  be opened. Before, only undo brought back one closed by hand
  ([#71](https://github.com/omernazir-10xe/mlir-pass-lens/issues/71)).
- Collapsing an op's producers or consumers, or hiding an op, also hides what
  an earlier focus had shown through it. Before, those ops stayed
  ([#70](https://github.com/omernazir-10xe/mlir-pass-lens/issues/70)).
- The right-click menu's _Open in Graph_, _Focus Here_, _Expand_, _Collapse_,
  _Trace to Focus_, _Hide_, _Open Region_ and _Open in New View_ did
  nothing; only their keys and hover links worked
  ([#64](https://github.com/omernazir-10xe/mlir-pass-lens/issues/64)).
- _Trace to Focus_ connects an inner loop and the loop around it whichever is
  the focus, and likewise any op and a region op around it. Before, with the
  outer loop as the focus, it found no direct path; with the inner one, the
  ops between the two faded as if they were off the trace
  ([#60](https://github.com/omernazir-10xe/mlir-pass-lens/issues/60)).
- Closing a region hides everything in it. Ops shown from an earlier focus
  inside it stayed; a trace that goes into it is cleared now
  ([#58](https://github.com/omernazir-10xe/mlir-pass-lens/issues/58)).
- A _Levels_ choice on the focus hides ops that are neither its producers nor
  its consumers, such as those an earlier focus had shown
  ([#58](https://github.com/omernazir-10xe/mlir-pass-lens/issues/58)).
- In an exported graph, the dots where lines part have the lines' colour
  instead of black
  ([#55](https://github.com/omernazir-10xe/mlir-pass-lens/issues/55)).
- In the graph, the box of an open region op is at least as wide as its
  header, so a long name no longer runs past its right edge, and no longer
  taller than its body needs
  ([#47](https://github.com/omernazir-10xe/mlir-pass-lens/issues/47)).
- Reloading the window, or closing and reopening it, no longer closes the
  extension's editors. Dumps, diffs, navigation views and graphs come back
  where they were; a navigation view keeps its focus, expansions and collapsed
  IR, but not its undo history
  ([#33](https://github.com/omernazir-10xe/mlir-pass-lens/issues/33)).
- The `do` region's `scf.yield` of an `scf.while` is marked as a producer,
  at the level of the argument it carries its value into, instead of left
  unmarked in an opened region
  ([#41](https://github.com/omernazir-10xe/mlir-pass-lens/issues/41)).
- A block label (`^bb0(%u: f32):`) that declares a shown argument is
  highlighted whole, as signatures and loop headers are, in the colour of
  its argument closest to the focus. Before, only the argument's name was
  ([#31](https://github.com/omernazir-10xe/mlir-pass-lens/issues/31)).
- The flash on lines an expansion shows fades out evenly instead of
  flickering. It swapped one decoration for the next at each step, and a
  frame drawn between the two had no highlight; now it is a stack of
  translucent layers taken off one at a time
  ([#22](https://github.com/omernazir-10xe/mlir-pass-lens/issues/22)).
- _Focus Here_ on a node already shown (from the graph, or Enter in the
  view) keeps everything shown, as if it had been expanded from the new focus.
  Before, only what the new focus's own walk reached stayed, and the rest
  collapsed.
  Focus Here on a node not shown, and _Reset View_, start afresh
  ([#21](https://github.com/omernazir-10xe/mlir-pass-lens/issues/21)).
- _View as Graph_ stays a button in the navigation view's title bar, next to
  the ← → arrows, instead of dropping into the `…` menu when other buttons
  fill the bar
  ([#18](https://github.com/omernazir-10xe/mlir-pass-lens/issues/18)).
- Ctrl+click on a use whose definition is hidden now shows the definition, as
  F12 does ([#2](https://github.com/omernazir-10xe/mlir-pass-lens/issues/2)).
- `scf.while`: walks follow data between its regions and out of the loop.
  `scf.condition` passes its values on to the `do` region's arguments and
  out to the loop's results, and `scf.yield` carries its values back into
  the `before` region's arguments instead of to the results. Opening the
  loop as a producer numbers its body back from `scf.condition`
  ([#9](https://github.com/omernazir-10xe/mlir-pass-lens/issues/9)).
- In the graph, coloring only the direct producers and consumers of an open
  region op includes the producers whose lines go to an op inside it
  ([#84](https://github.com/omernazir-10xe/mlir-pass-lens/issues/84)).

## [1.0.0] - 2026-12-12

First release.

### Added

- Open a pass dump from a single file or a folder tree, from the view, the
  Command Palette or the Explorer; recent dumps, and the dump open at close
  reopens with the window.
- Pass list with Before and After paired, grouped flat, by scope, by phase
  (IREE phases, or your own with `mlirPassLens.phaseProfiles`), or by phase
  then scope; unchanged passes hidden on request, a filter, and _Save Pass
  As…_.
- Compare: diff with the previous pass, Before / After, or any two passes,
  with locations stripped on request.
- Navigation view: follow a value through its producers and consumers level
  by level, with focus, trace to focus, hide, undo and redo, region opening,
  and scrollbar marks.
- Next Pass / Previous Pass: the same view on the neighbouring dump, matched
  by `loc(...)` when the dump has locations.
- Data through memory: after bufferization, producers and consumers follow
  writes and reads of memref buffers (`mlirPassLens.navigation.memoryFlow`).
- Graph view: the navigation view drawn as a data-flow graph that follows
  every change, with region boxes, expand arrows, a code panel, and SVG and
  PNG export.
- _Show Dump Flags_: a guide to the flags that make the best dumps.

[Unreleased]: https://github.com/omernazir-10xe/mlir-pass-lens/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/omernazir-10xe/mlir-pass-lens/releases/tag/v1.0.0
