# Dumping passes for MLIR Pass Lens

MLIR prints pass dumps to **stderr**, so send stderr to the file.

## The basics

```sh
mlir-opt input.mlir --pass-pipeline=... \
  --mlir-print-ir-after-all --mlir-disable-threading 2> dump.mlir
```

```sh
iree-compile model.mlir -o model.vmfb \
  --mlir-print-ir-after-all --mlir-disable-threading 2> dump.mlir
```

## Flags

| Flag                                      | What it gives you                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `--mlir-print-ir-after-all`               | A dump after every pass. Required.                                                 |
| `--mlir-disable-threading`                | Passes in the order they ran, not interleaved across functions.                    |
| `--mlir-print-ir-before-all`              | Before/After pairs, for _Diff Before / After_.                                     |
| `--mlir-print-ir-after-change`            | Skips passes that changed nothing: a smaller dump.                                 |
| `--mlir-print-ir-tree-dir=<dir>`          | One file per pass in a folder, with exact scopes. Open it with _Open Dump Folder…_ |
| `--mlir-elide-elementsattrs-if-larger=16` | Keeps big constants (weights) out of the dump.                                     |
| `--mlir-print-debuginfo`                  | Adds `loc(...)`; diffs can strip them.                                             |

## A folder instead of one file

```sh
iree-compile model.mlir -o model.vmfb \
  --mlir-print-ir-after-all --mlir-print-ir-tree-dir=out/ir
```
