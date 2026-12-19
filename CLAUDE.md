# MLIR Pass Lens

VS Code extension that reads MLIR pass dumps as plain text: a pass list, diffs, and
navigation views and graphs that follow a value's producers and consumers. No MLIR
toolchain is involved, so all parsing is our own and must tolerate any text. What each
feature does is in [README.md](README.md), [docs/tutorial.md](docs/tutorial.md) and
[docs/user-guide.md](docs/user-guide.md).

## Layout

| Path                              | What it is                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `src/core/`                       | All parsing and logic, on plain strings and data. Never imports `vscode` (lint and a test check this).                    |
| `src/core/dump/`                  | Splits a dump file or tree folder into `Dump`s: headers, scopes, locations, fingerprints                                  |
| `src/core/passes/`, `phases/`     | Pairs Before/After dumps into pass entries; groups them by compiler phase (IREE profile built in)                         |
| `src/core/ssa/`                   | Parses one dump's IR into an `SsaGraph`: ops, regions, values, uses, memory dependences                                   |
| `src/core/nav/`                   | Navigation state and everything derived from it: walks, actions, trace, selection, line styles                            |
| `src/core/graph/`, `highlight/`   | The graph's model and its messages to and from the webview; MLIR syntax colours                                           |
| `src/ui/`                         | The VS Code side. Wired up in `src/extension.ts`.                                                                         |
| `src/webview/`                    | The graph page: runs in a browser, so no `vscode` and no Node. Bundled on its own, as `dist/graph.js`.                    |
| `test/unit/`, `test/integration/` | Vitest on code that doesn't need `vscode`, and on `package.json`; one suite in a real VS Code. Both use `test/fixtures/`. |
| `test/webview/`                   | Vitest on the graph page's drawing and colours, in a DOM (jsdom), with its own tsconfig.                                  |

## How data flows

- **Load:** `ui/session.ts` holds the open sources (dump files and folders), each with its
  own pass entries and phases. `core/dump/loadSource.ts` reads the dumps and
  `core/passes/analyzeDumps.ts` makes the entries and phases. A dump's URI finds its source
  by the source's generation: new on every load, but kept over a window reload if the
  dumps are the same.
- **Navigate:** `ui/nav/navigation.ts` opens a `NavView`: a graph (`GraphCache`), an
  immutable `NavState` and its undo history. The state holds only the focus and earlier
  foci, expansion points, the trace, hidden, opened and pinned ops, and the user's tags;
  `visibleNodes` derives what is shown.
- **Change a view:** an action in `core/nav/actions.ts` takes a state and returns a new
  one. `Navigation.run` applies it, then updates folds, decorations and the graph.
- **Draw the graph:** `graphModel` makes plain data from the same graph and state, and
  `ui/graph/graphPanel.ts` posts it to the webview. A click there comes back as a message
  and changes the view, which then redraws the graph. The webview has no navigation logic.

## Commands

```sh
npm run typecheck         # three tsconfigs: extension and unit tests, webview, integration tests
npm run lint              # eslint, then prettier --check; `npm run format` fixes formatting
npm test                  # unit tests, a few seconds; one file: npx vitest run test/unit/trace.test.ts
npm run package           # builds mlir-pass-lens.vsix
timeout 400 npm run test:integration > /tmp/integration.log 2>&1; echo $?   # about 30 s
```

CI runs typecheck, lint, unit tests and package on every PR, but not the integration
suite, so run every check before opening one; CI is a backstop. The integration
suite has no timeout of its own and reports only through its exit code and
`Integration tests failed:` in a noisy log; don't run it again just to read the result. It
runs headless when `xvfb-run` is installed, and otherwise opens a window.

## Rules that aren't obvious

- **Node keys don't outlive a graph.** `nodeKey` (`op:12`) is an index into one build. To
  find a node again after a source edit or window reload, use the identity keys in
  `core/ssa/graphCache.ts`; in another pass's dump, `core/nav/matchFocus.ts`.
- **Never mutate a `NavState`.** Walks and traces are cached per state object.
- **Change a view's state only through `Navigation.run`,** and read its state and graph
  inside the callback. Changes are queued, so values read before it may be stale.
- **Hiding an op doesn't change the view's text.** The document always holds the whole
  dump; hidden lines are folded. VS Code folds only in the active editor, and has no API
  to ask whether a fold is closed (`core/nav/foldState.ts` works it out).
- **There are three line numberings.** Graph lines count from the start of the dump.
  Convert to and from the view's document with `docLineOf` and `sourceAt`
  (`core/nav/render.ts`), and add `NavSource.startLine` for the source document.
- **The webview imports mostly types from `core`,** to keep the SSA code out of its
  bundle.
- **A new field in `NavState`** also goes in `sameState`, or changes to it are dropped,
  and in `savedState.ts` and `rebase.ts`, or it is lost on a window reload or source edit.
- **A new command, key or setting** goes in `package.json` too. `manifest.test.ts` checks
  that the two agree, and lists the expected keys and settings. Read settings with
  `readSetting`. A new graph message also needs its parser in `graphMessages.ts`.

## Making a change

- Every change gets an issue, a branch and a PR that starts with `Fixes #N.` and lists
  Changes and Tests. Don't merge until the maintainer approves. Merges are squashed.
- Add a test. Navigation tests use the small dumps in `test/fixtures/nav/`.
- For anything a user would notice, update the README, tutorial or user guide where they
  describe it.
- Comments and UI text are short, plain sentences. Comments say why, not what.
