func.func @o(%t: f32, %u: f32) -> f32 {
  %a = arith.negf %t : f32
  %b = arith.negf %u : f32
  %y = linalg.generic ins(%a, %b : f32, f32) outs(%t : f32) {
  ^bb0(%i: f32, %j: f32, %o: f32):
    %s = arith.addf %i, %j : f32
    linalg.yield %s : f32
  } -> f32
  %z = linalg.generic ins(%b, %a : f32, f32) outs(%y : f32) {
  ^bb0(%i: f32, %j: f32, %o: f32):
    %s = arith.addf %i, %j : f32
    linalg.yield %s : f32
  } -> f32
  return %z : f32
}
