// -----// IR Dump After CSEPass: cse //----- //
func.func @f(%a: f32) -> f32 {
  %0 = arith.addf %a, %a : f32 loc("in.mlir":2:5)
  %1 = arith.mulf %0, %0 : f32 loc("in.mlir":3:5)
  return %1 : f32 loc("in.mlir":4:5)
}
// -----// IR Dump After CanonicalizerPass: canonicalize //----- //
func.func @f(%a: f32) -> f32 {
  %cst = arith.constant 1.0 : f32 loc("in.mlir":1:1)
  %0 = arith.addf %a, %cst : f32 loc("in.mlir":2:5)
  %1 = arith.mulf %0, %0 : f32 loc("in.mlir":3:5)
  return %1 : f32 loc("in.mlir":4:5)
}
// -----// IR Dump After FoldPass: fold //----- //
func.func @f(%a: f32) -> f32 {
  %0 = arith.mulf %a, %a : f32 loc("in.mlir":3:5)
  return %0 : f32 loc("in.mlir":4:5)
}
