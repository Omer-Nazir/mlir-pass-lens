func.func @captured(%x: f32, %lb: index, %ub: index, %step: index) -> f32 {
  %a = arith.addf %x, %x : f32
  %b = arith.mulf %a, %x : f32
  %loop = scf.for %i = %lb to %ub step %step iter_args(%acc = %x) -> (f32) {
    %c = arith.addf %acc, %b : f32
    scf.yield %c : f32
  }
  %d = arith.addf %loop, %x : f32
  %e = arith.mulf %x, %x : f32
  %outer = scf.for %j = %lb to %ub step %step iter_args(%acc2 = %x) -> (f32) {
    %f = arith.addf %acc2, %e : f32
    scf.yield %f : f32
  }
  %g = arith.addf %outer, %a : f32
  return %g : f32
}
