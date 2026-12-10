// -----// IR Dump After CSEPass: cse //----- //
#loc = loc("in.mlir":1:1)
module {
  func.func @f(%a: f32 loc("in.mlir":1:10)) -> f32 {
    %0 = arith.addf %a, %a : f32 loc(#loc1)
    return %0 : f32 loc(#loc)
  } loc(#loc)
} loc(#loc)
#loc1 = loc("in.mlir":2:5)
// -----// IR Dump After CanonicalizerPass: canonicalize //----- //
#loc = loc("in.mlir":1:1)
module {
  func.func @f(%a: f32 loc("in.mlir":1:10)) -> f32 {
    %0 = arith.addf %a, %a : f32 loc(#loc7)
    return %0 : f32 loc(#loc)
  } loc(#loc)
} loc(#loc)
#loc7 = loc("in.mlir":2:5)
