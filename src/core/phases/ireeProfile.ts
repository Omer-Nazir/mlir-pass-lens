import type { PhaseProfileSpec } from './profile';

/*
 * The phases and most of the rules are adapted from IREE Explorer
 * (https://github.com/angeryrohan/iree-explorer, src/model/pipeline.ts),
 * Copyright 2026 Rohan Singh, Apache-2.0. Changed here: rewritten as profile
 * data, with rules added and reordered. See THIRD_PARTY_NOTICES.md.
 */

/**
 * Built-in IREE profile. Rules list only passes specific to one phase; shared
 * passes (`iree-util-*`, `iree-flow-canonicalize`, the early device passes
 * `iree-hal-assign-target-devices` etc., generic MLIR passes) are left
 * unmatched on purpose and inherit the current phase. Rule order matters:
 * configuration (9) and hal (10) come before the generic codegen prefixes (11).
 */
export const IREE_PROFILE: PhaseProfileSpec = {
  name: 'IREE',
  detect: '^iree-',
  phases: [
    'input',
    'abi',
    'preprocessing',
    'global-optimization',
    'dispatch-creation',
    'flow',
    'stream',
    'executable-sources',
    'executable-configurations',
    'executable-targets',
    'hal',
    'vm',
  ],
  rules: [
    {
      match: '^(iree-auto-input-conversion|iree-import-|iree-input-|iree-sanitize-module-names)',
      phase: 'input',
    },
    { match: '^iree-abi-', phase: 'abi' },
    { match: '^iree-preprocessing-', phase: 'preprocessing' },
    { match: '^iree-global-opt-', phase: 'global-optimization' },
    {
      // Known IREE exception: despite their prefix, these run during global
      // optimization (checked on IREE 3.14 dumps). Listed before the
      // dispatch-creation rule because the first matching rule wins.
      match:
        '^iree-dispatch-creation-(insert-tensor-barriers|fold-unit-extent-dims|fold-reshapes-into-tensor-barriers)',
      phase: 'global-optimization',
    },
    { match: '^iree-dispatch-creation-', phase: 'dispatch-creation' },
    {
      match:
        '^(iree-flow-outline|iree-flow-annotate|iree-flow-deduplicate|iree-flow-initialize-empty|iree-flow-capture-dynamic|iree-flow-cleanup-tensor-shapes|iree-flow-export-benchmark)',
      phase: 'flow',
    },
    { match: '^iree-stream-', phase: 'stream' },
    {
      match: '^(iree-hal-materialize-interfaces|iree-hal-dump-executable-sources)',
      phase: 'executable-sources',
    },
    {
      match:
        '^(iree-hal-configure-|iree-hal-dump-executable-configurations|iree-codegen-create-dispatch-config)|select-lowering-strategy|materialize-user-configs',
      phase: 'executable-configurations',
    },
    {
      match:
        '^(iree-hal-conversion|iree-hal-link-|iree-hal-serialize-|iree-hal-resolve-export-ordinals|iree-hal-materialize-resource-caches|iree-hal-memoize-|iree-hal-initialize-devices|iree-hal-outline-memoize)|link-executables$',
      phase: 'hal',
    },
    {
      match:
        '^(iree-codegen-|iree-llvmcpu-|iree-llvmgpu-|iree-spirv-|iree-rocdl-|iree-nvvm-|iree-vmvx-|iree-hal-translate-|iree-convert-to-llvm)',
      phase: 'executable-targets',
    },
    { match: '^iree-vm-', phase: 'vm' },
  ],
  nestedPriority: [],
  containerPasses: '^iree-op-pipeline-adaptor$',
  lookAhead: 3,
  restart: { earlyUntil: 'dispatch-creation', lateFrom: 'stream', confirm: 2 },
};
