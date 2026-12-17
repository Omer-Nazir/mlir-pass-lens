func.func @u(%src: tensor<8x16xf32>, %dst: tensor<1x16x8x1xf32>) -> tensor<1x16x8x1xf32> {
  %c8 = arith.constant 8 : index
  %c16 = arith.constant 16 : index
  %c0_i64 = arith.constant 0 : i64
  %6:2 = iree_codegen.ukernel.generic "iree_uk_pack" ins(%src : tensor<8x16xf32>) outs(%dst : tensor<1x16x8x1xf32>) (%c8, %c16, %c8, %c0_i64 : index, index, index, i64) fn_def_attrs {hal.import.bitcode = true} strided_dims([[0, 1], [0, 1]]) -> tensor<1x16x8x1xf32>, i32
  return %6#0 : tensor<1x16x8x1xf32>
}
