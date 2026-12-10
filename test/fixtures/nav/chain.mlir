func.func @f(%arg0: f32, %m: memref<f32>) -> f32 {
  %0 = arith.addf %arg0, %arg0 : f32
  %c = arith.constant 1.0 : f32
  %unused = arith.constant 2.0 : f32
  %1 = arith.mulf %0, %c : f32
  %2 = arith.subf %1, %0 : f32
  %3 = arith.negf %2 : f32
  memref.store %3, %m[] : memref<f32>
  return %3 : f32
}
