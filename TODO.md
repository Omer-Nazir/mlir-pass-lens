# TODO

## Known issues

- **Top-of-dump gap shows one line.** A gap fold starts on the line above the
  hidden run, so when the hidden run starts at the first line of the dump, that
  first line stays visible.
- **Gap label stays after a manual unfold.** The `⋯ N lines` label is a
  decoration. VS Code doesn't tell extensions whether a region is folded, so the
  label stays when the user unfolds a gap by hand.
- **Off-screen gaps refold on re-render.** After an action, a gap the user
  unfolded by hand is folded again if it is off screen. Gaps on screen keep
  their state (same reason: no fold-state API).
- **Ctrl+click on a use whose definition is hidden does nothing.** The
  definition provider can't change the view's state. F12 (Go to Definition)
  works and reveals the definition.
- **Opening a navigation view misses the 300 ms target.** It takes 380–530 ms.
  Core work is 150–190 ms on a 22k-line dump; the rest is VS Code's editor and
  fold setup, which costs about 350 ms even for a 10-line file. Switching from
  hidden mode back to gaps mode takes 300–340 ms for the same reason.
- **Decorations not checked by eye.** Role colours, trace marks and region
  argument labels are unit-tested as a style model, but nobody has reviewed
  them on screen yet.
- **Memory data flow is not tracked** (by design, see README). An op that reads
  a memref doesn't depend on the op that wrote it, which matters after
  bufferization.

## Next features (v2, from SPEC §11)

- **Follow the focus across passes.** _Next Pass_ / _Previous Pass_ open the
  same navigation view on the neighbouring dump, focused on the matching op.
  Match on `loc(...)` (needs `--mlir-print-debuginfo`), falling back to op
  name and position. Split and fused ops need a defined behaviour.
- **Loop-carried values.** Follow iter_args and loop results back through
  `scf.yield` to the matching yield operand (SPEC §6.4). Today a producer walk
  stops at these block arguments.
- **Scrollbar overview.** In navigation views, mark where visible ops sit in
  the dump with coloured marks in the overview ruler, one colour per role plus
  the trace, to show how spread out producers and consumers are.

## Ideas (not in the spec yet)

- Make region argument labels (`%in: f32 ← %3`) clickable. They are
  decorations now, so only F12 / Ctrl+click on the argument itself jumps to the
  operand.
- Let Ctrl+click on a use with a hidden definition expand the view to show it,
  the same as F12.
