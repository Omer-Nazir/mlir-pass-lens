// -----// IR Dump After CSEPass: cse //----- //
func.func @f(%x: tensor<4x8xf32>, %w: tensor<8x16xf32>, %qx: tensor<4x8xi8>, %qw: tensor<8x16xi8>, %s: tensor<16xf32>) -> tensor<4x16xf32> {
  %cst = arith.constant 0.0 : f32 loc("m.mlir":1:1)
  %0 = tensor.empty() : tensor<4x16xf32> loc("m.mlir":7:3)
  %1 = linalg.fill ins(%cst : f32) outs(%0 : tensor<4x16xf32>) -> tensor<4x16xf32> loc("m.mlir":7:3)
  %2 = linalg.matmul ins(%x, %w : tensor<4x8xf32>, tensor<8x16xf32>) outs(%1 : tensor<4x16xf32>) -> tensor<4x16xf32> loc("m.mlir":7:3)
  return %2 : tensor<4x16xf32> loc("m.mlir":8:3)
}
// -----// IR Dump After QuantizedMatmulPass: quantized-matmul //----- //
func.func @f(%x: tensor<4x8xf32>, %w: tensor<8x16xf32>, %qx: tensor<4x8xi8>, %qw: tensor<8x16xi8>, %s: tensor<16xf32>) -> tensor<4x16xf32> {
  %c0 = arith.constant 0 : i32 loc(unknown)
  %0 = tensor.empty() : tensor<4x16xi32> loc("m.mlir":7:3)
  %1 = linalg.fill ins(%c0 : i32) outs(%0 : tensor<4x16xi32>) -> tensor<4x16xi32> loc("m.mlir":7:3)
  %2 = linalg.generic ins(%qx, %qw : tensor<4x8xi8>, tensor<8x16xi8>) outs(%1 : tensor<4x16xi32>) -> tensor<4x16xi32> loc("m.mlir":7:3)
  %3 = tensor.empty() : tensor<16xi32> loc("m.mlir":7:3)
  %4 = linalg.fill ins(%c0 : i32) outs(%3 : tensor<16xi32>) -> tensor<16xi32> loc("m.mlir":7:3)
  %5 = linalg.generic ins(%qw : tensor<8x16xi8>) outs(%4 : tensor<16xi32>) -> tensor<16xi32> loc("m.mlir":7:3)
  %6 = tensor.empty() : tensor<4x16xf32> loc("m.mlir":7:3)
  %7 = linalg.generic ins(%2, %5, %s : tensor<4x16xi32>, tensor<16xi32>, tensor<16xf32>) outs(%6 : tensor<4x16xf32>) -> tensor<4x16xf32> loc("m.mlir":7:3)
  return %7 : tensor<4x16xf32> loc("m.mlir":8:3)
}
// -----// IR Dump After CanonicalizerPass: canonicalize //----- //
func.func @f(%x: tensor<4x8xf32>, %w: tensor<8x16xf32>, %qx: tensor<4x8xi8>, %qw: tensor<8x16xi8>, %s: tensor<16xf32>) -> tensor<4x16xf32> {
  %c0 = arith.constant 0 : i32 loc(unknown)
  %c1 = arith.constant 1 : i32 loc(unknown)
  %10 = tensor.empty() : tensor<4x16xi32> loc("m.mlir":7:3)
  %11 = linalg.fill ins(%c0 : i32) outs(%10 : tensor<4x16xi32>) -> tensor<4x16xi32> loc("m.mlir":7:3)
  %12 = linalg.generic ins(%qx, %qw : tensor<4x8xi8>, tensor<8x16xi8>) outs(%11 : tensor<4x16xi32>) -> tensor<4x16xi32> loc("m.mlir":7:3)
  %13 = tensor.empty() : tensor<16xi32> loc("m.mlir":7:3)
  %14 = linalg.fill ins(%c0 : i32) outs(%13 : tensor<16xi32>) -> tensor<16xi32> loc("m.mlir":7:3)
  %15 = linalg.generic ins(%qw : tensor<8x16xi8>) outs(%14 : tensor<16xi32>) -> tensor<16xi32> loc("m.mlir":7:3)
  %16 = tensor.empty() : tensor<4x16xf32> loc("m.mlir":7:3)
  %17 = linalg.generic ins(%12, %15, %s : tensor<4x16xi32>, tensor<16xi32>, tensor<16xf32>) outs(%16 : tensor<4x16xf32>) -> tensor<4x16xf32> loc("m.mlir":7:3)
  return %17 : tensor<4x16xf32> loc("m.mlir":8:3)
}
