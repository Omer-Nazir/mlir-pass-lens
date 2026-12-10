// -----// IR Dump After CSEPass: cse //----- //
#map = affine_map<(d0) -> (d0)>
module {
  func.func @main(%arg0: tensor<4xf32>) -> tensor<4xf32> {
    return %arg0 : tensor<4xf32>
  }
}

input.mlir:3:5: warning: something odd here
Explanation that spans
    an indented second line
  %0 = linalg.matmul ins(%a, %b : tensor<4xf32>, tensor<4xf32>)
       ^
input.mlir:1:1: note: called from
// -----// IR Dump After CanonicalizerPass: canonicalize{max-iterations=10} //----- //
module {
  func.func @main(%arg0: tensor<4xf32>) -> tensor<4xf32> {
    return %arg0 : tensor<4xf32>
  }
}

some stray stdout text
===-------------------------------------------------------------------------===
                         ... Execution time report ...
===-------------------------------------------------------------------------===
  Total Execution Time: 0.0100 seconds

  ----Wall Time----  ----Name----
    0.0001 (  1.0%)  CSEPass
    0.0100 (100.0%)  Total
