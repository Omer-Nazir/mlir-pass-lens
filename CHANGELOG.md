# Changelog

## 1.0.2

- Credits [IREE Explorer](https://github.com/angeryrohan/iree-explorer) by Rohan
  Singh, which the built-in IREE phase rules are adapted from and which inspired
  the pass list. Earlier versions left this out.

## 1.0.1

- The README's first picture shows the Passes view too, beside the navigation
  view and its graph.

## 1.0.0

First release. Reads MLIR pass dumps from `mlir-opt`, IREE, Triton,
torch-mlir and the like, as one file or one file per pass; no MLIR toolchain
needed.

- **Pass list:** the passes in the order they ran, grouped by scope or by
  compiler phase (IREE's built in, your own with `mlirPassLens.phaseProfiles`).
  Passes that changed nothing are hidden; a filter finds passes by name.
- **Compare passes:** diff a pass with the previous one, its own before and
  after, or any two passes, also across dumps, with locations stripped so
  renumbering doesn't show as a change.
- **Follow a value:** Ctrl+Alt+N opens a navigation view on the value at the
  cursor, with its producers and consumers. Expand and collapse them a step,
  a few levels or all the way, trace the paths between two values, open
  regions, follow loop-carried values, and undo any of it.
- **Step through passes:** move a navigation view to the previous or next pass
  that changed something; ops are matched by location, so fused ops show
  everything they were made of.
- **Graph:** draw the navigation view as a data-flow graph beside it, with
  regions you open in place, pins, tags, probes, line highlighting, and export
  to SVG or PNG.
- **Data through memory:** after bufferization, navigation and the graph follow
  data through memref buffers as well as SSA values.
- Several dumps open at once, a recent-dumps list, and open dumps restored on
  window reload.
- A tutorial and a user guide, opened from the Command Palette.
