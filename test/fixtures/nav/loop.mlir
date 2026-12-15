func.func @loop(%init: f32, %x: f32, %lb: index, %ub: index, %step: index) -> f32 {
  %zero = arith.constant 0.0 : f32
  %r:2 = scf.for %i = %lb to %ub step %step iter_args(%acc = %init, %sum = %zero) -> (f32, f32) {
    %m = arith.mulf %acc, %x : f32
    %in = scf.for %j = %lb to %ub step %step iter_args(%a = %m) -> (f32) {
      %p = arith.mulf %a, %x : f32
      %q = arith.addf %p, %sum : f32
      scf.yield %q : f32
    }
    %next = arith.addf %in, %x : f32
    %s = arith.addf %sum, %next : f32
    scf.yield %next, %s : f32, f32
  }
  %out = arith.addf %r#0, %r#1 : f32
  %lim = arith.constant 100.0 : f32
  %w = scf.while (%v = %out) : (f32) -> f32 {
    %c = arith.cmpf olt, %v, %lim : f32
    scf.condition(%c) %v : f32
  } do {
  ^bb0(%u: f32):
    %d = arith.mulf %u, %x : f32
    scf.yield %d : f32
  }
  %res = arith.negf %w : f32
  return %res : f32
}
