func.func @matmul(%lhs: tensor<64x128xf32>, %rhs: tensor<128x32xf32>) -> tensor<64x32xf32> {
  %zero = arith.constant 0.0 : f32
  %empty = tensor.empty() : tensor<64x32xf32>
  %acc = linalg.fill ins(%zero : f32) outs(%empty : tensor<64x32xf32>) -> tensor<64x32xf32>
  %out = linalg.matmul ins(%lhs, %rhs : tensor<64x128xf32>, tensor<128x32xf32>)
                       outs(%acc : tensor<64x32xf32>) -> tensor<64x32xf32>
  return %out : tensor<64x32xf32>
}
