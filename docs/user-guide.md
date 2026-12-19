# User guide

Everything MLIR Pass Lens does, page by page. New to it? Start with the
[tutorial](tutorial.md), a ten-minute tour.

MLIR Pass Lens reads MLIR pass dumps: it lists the passes, shows what each one changed, and
follows a value through the IR in a navigation view and a graph. The navigation view and the
graph also work on any MLIR file, without a dump.

Edge cases on each page are folded under **Details**: click to open them. The pictures are
from the extension itself, on real IREE dumps and the extension's test files.

## Pages

### 1. [Open a dump](guide/open.md)

Get a dump into the pass list.

- [Ways to open](guide/open.md#ways-to-open): the open buttons, menus and commands
- [Open Recent](guide/open.md#open-recent): the last 10 dumps you opened
- [Several dumps](guide/open.md#several-dumps): more than one dump at once
- [Reload and close](guide/open.md#reload-and-close): read a dump again, or close it
- [Dump documents](guide/open.md#dump-documents): a pass's IR in an editor, saving it
- [Make a dump](guide/open.md#make-a-dump): the compiler flags to use
- [What a dump must look like](guide/open.md#what-a-dump-must-look-like): files and tree
  folders, for when a dump doesn't look right

### 2. [Pass list and diffs](guide/pass-list.md)

Find a pass, read its IR, and see what it changed.

- [Filter](guide/pass-list.md#filter): find passes by name
- [Grouping](guide/pass-list.md#grouping): flat, by scope or by phase
- [Phases](guide/pass-list.md#phases): the stages of a compiler pipeline
- [Rows and tooltips](guide/pass-list.md#rows-and-tooltips): what each row says
- [Unchanged passes and containers](guide/pass-list.md#unchanged-passes-and-containers): the
  passes the list hides
- [Open a pass](guide/pass-list.md#open-a-pass): its After or Before
- [Diffs](guide/pass-list.md#diffs): compare a pass with the one before, or any two passes
- [Title bar](guide/pass-list.md#title-bar): the pass list's buttons
- [Legend: pass list icons](guide/pass-list.md#legend-pass-list-icons): what each icon means

### 3. [Follow a value](guide/follow-a-value.md)

The ideas the navigation view and the graph share.

- [The focus](guide/follow-a-value.md#the-focus): the value a view is about
- [Roles, levels and badges](guide/follow-a-value.md#roles-levels-and-badges): ◆ ▲ ▼ ↻ ◇ and
  their colours
- [Expand and collapse](guide/follow-a-value.md#expand-and-collapse): grow the view one op at a
  time
- [Regions](guide/follow-a-value.md#regions): look inside an op's body
- [Probe](guide/follow-a-value.md#probe): see one op's neighbours without moving the focus
- [Trace to Focus](guide/follow-a-value.md#trace-to-focus): how a value connects to the focus
- [Hide and unhide](guide/follow-a-value.md#hide-and-unhide): take ops out of the view
- [Pin](guide/follow-a-value.md#pin): keep an op in view
- [Tags](guide/follow-a-value.md#tags): your own notes on an op
- [Memory flow](guide/follow-a-value.md#memory-flow): data that flows through memrefs
- [Co-focus](guide/follow-a-value.md#co-focus): one op that a pass turned into several
- [Undo and redo](guide/follow-a-value.md#undo-and-redo): each view's history
- [Focus, unfocus and reset](guide/follow-a-value.md#focus-unfocus-and-reset): change the focus,
  or start over
- [Whole graph and narrowing](guide/follow-a-value.md#whole-graph-and-narrowing): show
  everything, or only what matters
- [Step through passes](guide/follow-a-value.md#step-through-passes): follow the focus to the
  next or previous pass

### 4. [Navigation view](guide/navigation-view.md)

The editor tab that marks the ops around the focus.

- [Open a view](guide/navigation-view.md#open-a-view): on a value, or on a whole file
- [Collapse IR and hide locations](guide/navigation-view.md#collapse-ir-and-hide-locations):
  fold away what you don't need
- [Hovers](guide/navigation-view.md#hovers): what a hover shows, and its action links
- [Right-click menu](guide/navigation-view.md#right-click-menu): the actions on the op under
  the cursor
- [Status bar](guide/navigation-view.md#status-bar): the focus, and a picker of actions
- [Title bar](guide/navigation-view.md#title-bar): the view's buttons
- [Keys](guide/navigation-view.md#keys): keyboard shortcuts
- [Legend](guide/navigation-view.md#legend): what the badges, bars and colours look like

### 5. [Graph](guide/graph.md)

The navigation view drawn as boxes and lines.

- [Open a graph](guide/graph.md#open-a-graph): from a view or any MLIR editor
- [Mouse and keys](guide/graph.md#mouse-and-keys): what each click does
- [Right-click menus](guide/graph.md#right-click-menus): on a node, and on empty space
- [Node tooltip](guide/graph.md#node-tooltip): what a hover on a node shows
- [Pick a line](guide/graph.md#pick-a-line): see what a line links
- [Code panel](guide/graph.md#code-panel): a node's code under the graph
- [Title bar and export](guide/graph.md#title-bar-and-export): the graph's buttons, and saving
  it as SVG or PNG
- [Large graphs](guide/graph.md#large-graphs): graphs of more than 1,000 nodes
- [Legend](guide/graph.md#legend): what the boxes, marks and lines look like

### 6. [Reference](guide/reference.md)

Lists to look things up in.

- [Commands](guide/reference.md#commands): every command, and where to find it
- [Keys](guide/reference.md#keys): where the keys are listed
- [Settings](guide/reference.md#settings): every setting and its default
- [Phase profiles](guide/reference.md#phase-profiles): phases for your own pipeline
- [Theme colours](guide/reference.md#theme-colours): the colours you can change
- [Syntax colours in the code panel](guide/reference.md#syntax-colours-in-the-code-panel): how
  the code panel colours MLIR
- [Limits](guide/reference.md#limits): sizes and counts
- [Messages](guide/reference.md#messages): what each message means
- [Known issues](guide/reference.md#known-issues): where to report a bug
