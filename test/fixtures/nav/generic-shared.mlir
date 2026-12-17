func.func @s(%t: tensor<4xf32>, %u: tensor<4xf32>) -> tensor<4xf32> {
  %o = tensor.empty() : tensor<4xf32>
  %w = arith.negf %u : tensor<4xf32>
  %x = arith.negf %t : tensor<4xf32>
  %y = linalg.generic ins(%x, %w : tensor<4xf32>, tensor<4xf32>) outs(%o : tensor<4xf32>) {
  ^bb0(%in: f32, %in2: f32, %out: f32):
    %s = arith.addf %in, %in2 : f32
    %v = arith.addf %s, %out : f32
    linalg.yield %v : f32
  } -> tensor<4xf32>
  %z = arith.addf %y, %o : tensor<4xf32>
  return %z : tensor<4xf32>
}
