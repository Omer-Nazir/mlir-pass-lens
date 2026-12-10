func.func @t(%a: f32) -> f32 {
  %c = arith.constant 1.0 : f32
  %0 = arith.addf %a, %c : f32
  %1 = arith.mulf %0, %0 : f32
  %2 = arith.negf %0 : f32
  %3 = arith.addf %1, %2 : f32
  %4 = arith.subf %1, %c : f32
  %5 = arith.divf %2, %c : f32
  %6 = arith.addf %4, %5 : f32
  return %6 : f32
}
