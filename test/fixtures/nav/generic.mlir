func.func @g(%a: f32, %b: f32) -> f32 {
  %x = arith.negf %a : f32
  %y = linalg.generic ins(%x : f32) outs(%b : f32) {
  ^bb0(%in: f32, %out: f32):
    %s = arith.addf %in, %out : f32
    linalg.yield %s : f32
  } -> f32
  return %y : f32
}
