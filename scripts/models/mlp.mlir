#map_bias = affine_map<(d0, d1) -> (d1)>
#map_id = affine_map<(d0, d1) -> (d0, d1)>

func.func @mlp(%x: tensor<16x64xf32>,
               %w0: tensor<64x128xf32>, %b0: tensor<128xf32>,
               %w1: tensor<128x128xf32>, %b1: tensor<128xf32>,
               %w2: tensor<128x10xf32>, %b2: tensor<10xf32>) -> tensor<16x10xf32> {
  %zero = arith.constant 0.0 : f32

  %e0 = tensor.empty() : tensor<16x128xf32>
  %f0 = linalg.fill ins(%zero : f32) outs(%e0 : tensor<16x128xf32>) -> tensor<16x128xf32>
  %m0 = linalg.matmul ins(%x, %w0 : tensor<16x64xf32>, tensor<64x128xf32>) outs(%f0 : tensor<16x128xf32>) -> tensor<16x128xf32>
  %h0 = linalg.generic {indexing_maps = [#map_id, #map_bias, #map_id], iterator_types = ["parallel", "parallel"]}
      ins(%m0, %b0 : tensor<16x128xf32>, tensor<128xf32>) outs(%e0 : tensor<16x128xf32>) {
  ^bb0(%in: f32, %bias: f32, %out: f32):
    %s = arith.addf %in, %bias : f32
    %r = arith.maximumf %s, %zero : f32
    linalg.yield %r : f32
  } -> tensor<16x128xf32>

  %e1 = tensor.empty() : tensor<16x128xf32>
  %f1 = linalg.fill ins(%zero : f32) outs(%e1 : tensor<16x128xf32>) -> tensor<16x128xf32>
  %m1 = linalg.matmul ins(%h0, %w1 : tensor<16x128xf32>, tensor<128x128xf32>) outs(%f1 : tensor<16x128xf32>) -> tensor<16x128xf32>
  %h1 = linalg.generic {indexing_maps = [#map_id, #map_bias, #map_id], iterator_types = ["parallel", "parallel"]}
      ins(%m1, %b1 : tensor<16x128xf32>, tensor<128xf32>) outs(%e1 : tensor<16x128xf32>) {
  ^bb0(%in: f32, %bias: f32, %out: f32):
    %s = arith.addf %in, %bias : f32
    %r = arith.maximumf %s, %zero : f32
    linalg.yield %r : f32
  } -> tensor<16x128xf32>

  %e2 = tensor.empty() : tensor<16x10xf32>
  %f2 = linalg.fill ins(%zero : f32) outs(%e2 : tensor<16x10xf32>) -> tensor<16x10xf32>
  %m2 = linalg.matmul ins(%h1, %w2 : tensor<16x128xf32>, tensor<128x10xf32>) outs(%f2 : tensor<16x10xf32>) -> tensor<16x10xf32>
  %out = linalg.generic {indexing_maps = [#map_id, #map_bias, #map_id], iterator_types = ["parallel", "parallel"]}
      ins(%m2, %b2 : tensor<16x10xf32>, tensor<10xf32>) outs(%e2 : tensor<16x10xf32>) {
  ^bb0(%in: f32, %bias: f32, %o: f32):
    %s = arith.addf %in, %bias : f32
    linalg.yield %s : f32
  } -> tensor<16x10xf32>
  return %out : tensor<16x10xf32>
}
