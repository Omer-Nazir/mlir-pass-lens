# MLIR Pass Lens

VS Code extension for reading MLIR pass dumps. Known issues and next work
are in `TODO.md`.

## Commands

- `npm run build`: bundle `src/extension.ts` to `dist/` with esbuild
- `npm test`: unit tests (vitest, `test/unit/**/*.test.ts`)
- `npm run test:integration`: VS Code test host (`test/integration/`). Needs
  the host's shared libraries (e.g. `libnss3`); without root, extract the
  .debs locally and put them on `LD_LIBRARY_PATH`.
- `npm run typecheck`, `npm run lint` (eslint + prettier check), `npm run format`
- `npm run package`: build and produce a `.vsix`
- `scripts/gen-dumps.sh <venv> [outdir]`: regenerate real IREE dumps (not in git)

## Layout

- `src/core/`: parsing, pass model, phases, SSA graph, navigation state. Pure
  TypeScript, **never imports `vscode`** (lint rule + `coreIsolation.test.ts`).
- `src/ui/`: everything that touches the VS Code API.
- `src/extension.ts`: activation and wiring only.
- `test/unit/`: unit tests with hand-written fixtures in `test/fixtures/`.

## Rules

- Node 18: pick dependency versions that run on it.
- Prefer zero runtime dependencies. Add one only when it is clearly worth it,
  and say why in the README.
- Where a task has separable parts, break it into phases and subphases and
  commit once per subphase; otherwise one commit per change. Subject: an
  imperative summary under 72 chars. Never amend or squash. Typecheck, lint
  and tests must pass first.
- When a change is done, install it, then tell the user to reload the window:
  `npm run package && code --install-extension mlir-pass-lens.vsix --force`
- Build only what the task asks for. Small single-purpose modules; no
  `utils`/`helpers`. Comments say why. No `any`, no unchecked casts.
- Code, comments and test names never cite docs (README, TODO or any
  other); they describe the behavior itself.
- Bad input never throws; real failures show one clear message.
- Measure before optimising. Targets: index a 200 MB dump in under 3 s, open a
  navigation view on a 20k-line dump in under 700 ms, any expand, collapse or
  undo in under 50 ms.
