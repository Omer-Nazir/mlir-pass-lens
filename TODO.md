# TODO

## Known issues

- **Off-screen gaps refold on re-render.** After an action, a gap the user
  unfolded by hand is folded again if it is off screen. Gaps on screen keep
  their state (same reason: no fold-state API).
- **Ctrl+click on a use whose definition is hidden does nothing.** The
  definition provider can't change the view's state. F12 (Go to Definition)
  works and reveals the definition.
- **Decorations not checked by eye.** Role colours, trace marks and region
  argument labels are unit-tested as a style model, but nobody has reviewed
  them on screen yet.

## Next features (v2)

- **Loop-carried values.** Follow iter_args and loop results back through
  `scf.yield` to the matching yield operand. Today a producer walk stops at
  these block arguments.

## Ideas

- Make region argument labels (`%in: f32 ← %3`) clickable. They are
  decorations now, so only F12 / Ctrl+click on the argument itself jumps to the
  operand.
- Let Ctrl+click on a use with a hidden definition expand the view to show it,
  the same as F12.
