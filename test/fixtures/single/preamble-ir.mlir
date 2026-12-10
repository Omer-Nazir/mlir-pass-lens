!t = tensor<4xf32>
func.func @main(%arg0: !t) -> !t {
  return %arg0 : !t
}
// -----// IR Dump Before CSE (cse) ('func.func' operation: @main) //----- //
func.func @main(%arg0: tensor<4xf32>) -> tensor<4xf32> {
  return %arg0 : tensor<4xf32>
}
