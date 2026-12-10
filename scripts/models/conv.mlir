func.func @conv(%input: tensor<1x34x34x16xf32>, %filter: tensor<3x3x16x32xf32>) -> tensor<1x32x32x32xf32> {
  %zero = arith.constant 0.0 : f32
  %empty = tensor.empty() : tensor<1x32x32x32xf32>
  %acc = linalg.fill ins(%zero : f32) outs(%empty : tensor<1x32x32x32xf32>) -> tensor<1x32x32x32xf32>
  %out = linalg.conv_2d_nhwc_hwcf {dilations = dense<1> : tensor<2xi64>, strides = dense<1> : tensor<2xi64>}
      ins(%input, %filter : tensor<1x34x34x16xf32>, tensor<3x3x16x32xf32>)
      outs(%acc : tensor<1x32x32x32xf32>) -> tensor<1x32x32x32xf32>
  return %out : tensor<1x32x32x32xf32>
}
