// -----// IR Dump After Canonicalizer (canonicalize) //----- //
func.func @k() {
  return
}

// -----// IR Dump After LowerModule (lower-module) //----- //
module {
  func.func @k() {
    return
  }
}

// -----// IR Dump After TranslateVariant (translate-variant) //----- //
hal.executable.variant public @v target(<"llvm-cpu", "embedded-elf-x86_64">) {
  builtin.module {
    func.func @k() {
      return
    }
  }
}

// -----// IR Dump After TranslateExecutables (translate-executables) //----- //
hal.executable private @e {
  hal.executable.variant public @v target(<"llvm-cpu", "embedded-elf-x86_64">) {
    builtin.module {
      func.func @k() {
        return
      }
    }
  }
}

// -----// IR Dump After Inliner (inline) //----- //
#map = affine_map<(d0) -> (d0)>
module attributes {stream.affinity.default = #hal.device.affinity<@__device_0>} {
  util.func public @main() {
    util.return
  }
  hal.executable private @e {
    hal.executable.variant public @v target(<"llvm-cpu", "embedded-elf-x86_64">) {
      builtin.module {
        func.func @k() {
          return
        }
      }
    }
  }
}

// -----// IR Dump After CSE (cse) //----- //
util.func public @main() {
  util.return
}

