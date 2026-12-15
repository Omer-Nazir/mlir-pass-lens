func.func @memory(%in: memref<16xf32>, %out: memref<16xf32>, %x: f32, %lb: index, %ub: index, %step: index) -> f32 {
  %c0 = arith.constant 0 : index
  %zero = arith.constant 0.0 : f32
  %buf = memref.alloc() : memref<16xf32>
  %a = memref.assume_alignment %buf, 64 : memref<16xf32>
  linalg.fill ins(%zero : f32) outs(%a : memref<16xf32>)
  memref.copy %in, %buf : memref<16xf32> to memref<16xf32>
  scf.for %i = %lb to %ub step %step {
    %s = memref.subview %buf[%i] [4] [1] : memref<16xf32> to memref<4xf32, strided<[1], offset: ?>>
    %v = vector.transfer_read %s[%c0], %zero : memref<4xf32, strided<[1], offset: ?>>, vector<4xf32>
    %bx = vector.broadcast %x : f32 to vector<4xf32>
    %w = arith.mulf %v, %bx : vector<4xf32>
    vector.transfer_write %w, %s[%c0] : vector<4xf32>, memref<4xf32, strided<[1], offset: ?>>
  }
  linalg.generic {indexing_maps = [affine_map<(d0) -> (d0)>, affine_map<(d0) -> (d0)>], iterator_types = ["parallel"]} ins(%buf : memref<16xf32>) outs(%out : memref<16xf32>) {
  ^bb0(%b: f32, %o: f32):
    %sum = arith.addf %b, %o : f32
    linalg.yield %sum : f32
  }
  %first = memref.load %out[%c0] : memref<16xf32>
  %res = arith.addf %first, %x : f32
  memref.store %res, %buf[%c0] : memref<16xf32>
  %back = memref.load %buf[%c0] : memref<16xf32>
  memref.dealloc %buf : memref<16xf32>
  return %back : f32
}
