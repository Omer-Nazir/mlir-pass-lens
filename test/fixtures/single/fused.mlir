// -----// IR Dump After ElideAsyncCopiesPass (iree-stream-elide-async-copies) //----- //
#executable_target_vmvx_bytecode_fb = #hal.executable.target<"vmvx", "vmvx-bytecode-fb", {iree.encoding.resolver = #iree_cpu.vmvx_encoding_resolver<>, ukernels = "none"}>
#loc1 = loc("two.mlir":4:8)
#loc2 = loc("two.mlir":1:1)
#loc3 = loc("two.mlir":5:8)
#loc4 = loc("two.mlir":9:8)
#map = affine_map<(d0) -> (d0)>
#map1 = affine_map<(d0, d1, d2) -> (d2, d0)>
#map2 = affine_map<(d0, d1, d2) -> (d2, d1)>
#map3 = affine_map<(d0, d1, d2) -> (d0, d1)>
#device_target_local = #hal.device.target<"local", [#executable_target_vmvx_bytecode_fb]> : !hal.device
#loc12 = loc(callsite(#loc1 at #loc2))
#loc13 = loc(callsite(#loc3 at #loc2))
#loc14 = loc(callsite(#loc4 at #loc2))
module attributes {stream.affinity.default = #hal.device.affinity<@__device_0>} {
  util.global private @__device_0 = #device_target_local loc(#loc)
  stream.executable private @two_dispatch_0 {
    stream.executable.export public @two_dispatch_0_elementwise_64_f32 workgroups() -> (index, index, index) {
      %x, %y, %z = iree_tensor_ext.dispatch.workgroup_count_from_slice() loc(#loc12)
      stream.return %x, %y, %z : index, index, index loc(#loc12)
    } loc(#loc12)
    builtin.module {
      func.func @two_dispatch_0_elementwise_64_f32(%arg0: !stream.binding loc(callsite(#loc1 at #loc2)), %arg1: !stream.binding loc(callsite(#loc1 at #loc2)), %arg2: !stream.binding loc(callsite(#loc1 at #loc2))) {
        %c0 = arith.constant 0 : index loc(#loc12)
        %0 = stream.binding.subspan %arg0[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> loc(#loc12)
        %1 = stream.binding.subspan %arg1[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> loc(#loc12)
        %2 = stream.binding.subspan %arg2[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<64xf32>> loc(#loc12)
        %3 = iree_tensor_ext.dispatch.tensor.load %0, offsets = [0], sizes = [64], strides = [1] : !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> -> tensor<64xf32> loc(#loc12)
        %4 = iree_tensor_ext.dispatch.tensor.load %1, offsets = [0], sizes = [64], strides = [1] : !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> -> tensor<64xf32> loc(#loc12)
        %5 = tensor.empty() : tensor<64xf32> loc(#loc12)
        %6 = linalg.generic {indexing_maps = [#map, #map, #map], iterator_types = ["parallel"]} ins(%3, %4 : tensor<64xf32>, tensor<64xf32>) outs(%5 : tensor<64xf32>) {
        ^bb0(%in: f32 loc(callsite(#loc1 at #loc2)), %in_0: f32 loc(callsite(#loc1 at #loc2)), %out: f32 loc(callsite(#loc1 at #loc2))):
          %7 = arith.mulf %in, %in_0 : f32 loc(#loc12)
          linalg.yield %7 : f32 loc(#loc12)
        } -> tensor<64xf32> loc(#loc12)
        iree_tensor_ext.dispatch.tensor.store %6, %2, offsets = [0], sizes = [64], strides = [1] : tensor<64xf32> -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<64xf32>> loc(#loc12)
        return loc(#loc12)
      } loc(#loc12)
    } loc(#loc12)
  } loc(#loc12)
  stream.executable private @two_dispatch_1 {
    stream.executable.export public @two_dispatch_1_elementwise_64_f32 workgroups() -> (index, index, index) {
      %x, %y, %z = iree_tensor_ext.dispatch.workgroup_count_from_slice() loc(#loc13)
      stream.return %x, %y, %z : index, index, index loc(#loc13)
    } loc(#loc13)
    builtin.module {
      func.func @two_dispatch_1_elementwise_64_f32(%arg0: !stream.binding loc(callsite(#loc3 at #loc2)), %arg1: !stream.binding loc(callsite(#loc3 at #loc2))) {
        %c0 = arith.constant 0 : index loc(#loc13)
        %0 = stream.binding.subspan %arg0[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> loc(#loc13)
        %1 = stream.binding.subspan %arg1[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<64xf32>> loc(#loc13)
        %2 = iree_tensor_ext.dispatch.tensor.load %0, offsets = [0], sizes = [64], strides = [1] : !iree_tensor_ext.dispatch.tensor<readonly:tensor<64xf32>> -> tensor<64xf32> loc(#loc13)
        %3 = tensor.empty() : tensor<64xf32> loc(#loc13)
        %4 = linalg.generic {indexing_maps = [#map, #map], iterator_types = ["parallel"]} ins(%2 : tensor<64xf32>) outs(%3 : tensor<64xf32>) {
        ^bb0(%in: f32 loc(callsite(#loc3 at #loc2)), %out: f32 loc(callsite(#loc3 at #loc2))):
          %5 = math.exp %in : f32 loc(#loc13)
          linalg.yield %5 : f32 loc(#loc13)
        } -> tensor<64xf32> loc(#loc13)
        iree_tensor_ext.dispatch.tensor.store %4, %1, offsets = [0], sizes = [64], strides = [1] : tensor<64xf32> -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<64xf32>> loc(#loc13)
        return loc(#loc13)
      } loc(#loc13)
    } loc(#loc13)
  } loc(#loc13)
  stream.executable private @two_dispatch_2 {
    stream.executable.export public @two_dispatch_2_matmul_16x16x4_f32 workgroups() -> (index, index, index) {
      %x, %y, %z = iree_tensor_ext.dispatch.workgroup_count_from_slice() loc(#loc14)
      stream.return %x, %y, %z : index, index, index loc(#loc14)
    } loc(#loc14)
    builtin.module {
      func.func @two_dispatch_2_matmul_16x16x4_f32(%arg0: !stream.binding loc(callsite(#loc1 at #loc2)), %arg1: !stream.binding loc(callsite(#loc3 at #loc2)), %arg2: !stream.binding loc(callsite(#loc4 at #loc2))) {
        %cst = arith.constant 0.000000e+00 : f32 loc(#loc15)
        %c0 = arith.constant 0 : index loc(#loc14)
        %0 = stream.binding.subspan %arg0[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<readonly:tensor<4x16xf32>> loc(#loc12)
        %1 = stream.binding.subspan %arg1[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<readonly:tensor<4x16xf32>> loc(#loc13)
        %2 = stream.binding.subspan %arg2[%c0] : !stream.binding -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<16x16xf32>> loc(#loc14)
        %3 = iree_tensor_ext.dispatch.tensor.load %0, offsets = [0, 0], sizes = [4, 16], strides = [1, 1] : !iree_tensor_ext.dispatch.tensor<readonly:tensor<4x16xf32>> -> tensor<4x16xf32> loc(#loc14)
        %4 = iree_tensor_ext.dispatch.tensor.load %1, offsets = [0, 0], sizes = [4, 16], strides = [1, 1] : !iree_tensor_ext.dispatch.tensor<readonly:tensor<4x16xf32>> -> tensor<4x16xf32> loc(#loc14)
        %5 = tensor.empty() : tensor<16x16xf32> loc(#loc16)
        %6 = linalg.fill ins(%cst : f32) outs(%5 : tensor<16x16xf32>) -> tensor<16x16xf32> loc(#loc17)
        %7 = linalg.matmul indexing_maps = [#map1, #map2, #map3] ins(%3, %4 : tensor<4x16xf32>, tensor<4x16xf32>) outs(%6 : tensor<16x16xf32>) -> tensor<16x16xf32> loc(#loc14)
        iree_tensor_ext.dispatch.tensor.store %7, %2, offsets = [0, 0], sizes = [16, 16], strides = [1, 1] : tensor<16x16xf32> -> !iree_tensor_ext.dispatch.tensor<writeonly:tensor<16x16xf32>> loc(#loc14)
        return loc(#loc14)
      } loc(#loc14)
    } loc(#loc14)
  } loc(#loc14)
  util.func public @two(%arg0: !hal.buffer_view, %arg1: !hal.buffer_view) -> !hal.buffer_view attributes {iree.abi.stub, iree.reflection = {iree.abi.declaration = "sync func @two(%input0: !hal.buffer_view, %input1: !hal.buffer_view) -> (%output0: !hal.buffer_view)"}} {
    %c1024 = arith.constant 1024 : index loc(#loc14)
    %c0 = arith.constant 0 : index loc(#loc8)
    %c256 = arith.constant 256 : index loc(#loc8)
    %c16 = arith.constant 16 : index loc(#loc8)
    %c4 = arith.constant 4 : index loc(#loc8)
    %element_type_f32 = hal.element_type<f32> : i32 loc(#loc18)
    %dense_row_major = hal.encoding_type<dense_row_major> : i32 loc(#loc18)
    hal.buffer_view.assert<%arg0 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(#loc18)
    %0 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg0 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(#loc18)
    hal.buffer_view.assert<%arg1 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(#loc19)
    %1 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg1 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(#loc19)
    %2 = stream.async.dispatch on(#hal.device.affinity<@__device_0>) @two_dispatch_0::@two_dispatch_0_elementwise_64_f32(%0[%c0 to %c256 for %c256], %1[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}, !stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(#loc12)
    %3 = stream.async.dispatch on(#hal.device.affinity<@__device_0>) @two_dispatch_1::@two_dispatch_1_elementwise_64_f32(%0[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(#loc13)
    %4 = stream.async.dispatch on(#hal.device.affinity<@__device_0>) @two_dispatch_2::@two_dispatch_2_matmul_16x16x4_f32(%2[%c0 to %c256 for %c256], %3[%c0 to %c256 for %c256]) : (!stream.resource<transient>{%c256}, !stream.resource<transient>{%c256}) -> !stream.resource<external>{%c1024} loc(#loc14)
    %5 = stream.tensor.export on(#hal.device.affinity<@__device_0>) %4 : tensor<16x16xf32> in !stream.resource<external>{%c1024} -> !hal.buffer_view loc(#loc20)
    util.return %5 : !hal.buffer_view loc(#loc2)
  } loc(#loc2)
} loc(#loc)
#loc = loc("two.mlir":0:0)
#loc5 = loc("two.mlir":7:8)
#loc6 = loc("two.mlir":6:8)
#loc7 = loc("two.mlir":8:8)
#loc8 = loc(unknown)
#loc9 = loc("two.mlir":2:8)
#loc10 = loc("two.mlir":3:8)
#loc11 = loc("two.mlir":10:8)
#loc15 = loc(callsite(#loc5 at #loc2))
#loc16 = loc(callsite(#loc6 at #loc2))
#loc17 = loc(callsite(#loc7 at #loc2))
#loc18 = loc(callsite(#loc9 at #loc2))
#loc19 = loc(callsite(#loc10 at #loc2))
#loc20 = loc(callsite(#loc11 at #loc2))

// -----// IR Dump After ScheduleExecutionPass (iree-stream-schedule-execution) //----- //
util.func public @two(%arg0: !hal.buffer_view, %arg1: !hal.buffer_view) -> !hal.buffer_view attributes {iree.abi.stub, iree.reflection = {iree.abi.declaration = "sync func @two(%input0: !hal.buffer_view, %input1: !hal.buffer_view) -> (%output0: !hal.buffer_view)"}} {
  %c1024 = arith.constant 1024 : index loc(callsite("two.mlir":9:8 at "two.mlir":1:1))
  %c0 = arith.constant 0 : index loc(unknown)
  %c256 = arith.constant 256 : index loc(unknown)
  %c16 = arith.constant 16 : index loc(unknown)
  %c4 = arith.constant 4 : index loc(unknown)
  %element_type_f32 = hal.element_type<f32> : i32 loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  %dense_row_major = hal.encoding_type<dense_row_major> : i32 loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  hal.buffer_view.assert<%arg0 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  %0 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg0 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  hal.buffer_view.assert<%arg1 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(callsite("two.mlir":3:8 at "two.mlir":1:1))
  %1 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg1 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(callsite("two.mlir":3:8 at "two.mlir":1:1))
  %results, %result_timepoint = stream.async.execute on(#hal.device.affinity<@__device_0>) with(%0 as %arg2: !stream.resource<external>{%c256}, %1 as %arg3: !stream.resource<external>{%c256}) -> !stream.resource<external>{%c1024} {
    %4 = stream.async.dispatch @two_dispatch_0::@two_dispatch_0_elementwise_64_f32(%arg2[%c0 to %c256 for %c256], %arg3[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}, !stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(callsite("two.mlir":4:8 at "two.mlir":1:1))
    %5 = stream.async.dispatch @two_dispatch_1::@two_dispatch_1_elementwise_64_f32(%arg2[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(callsite("two.mlir":5:8 at "two.mlir":1:1))
    %6 = stream.async.dispatch @two_dispatch_2::@two_dispatch_2_matmul_16x16x4_f32(%4[%c0 to %c256 for %c256], %5[%c0 to %c256 for %c256]) : (!stream.resource<transient>{%c256}, !stream.resource<transient>{%c256}) -> !stream.resource<external>{%c1024} loc(callsite("two.mlir":9:8 at "two.mlir":1:1))
    stream.yield %6 : !stream.resource<external>{%c1024} loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  } => !stream.timepoint loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  %2 = stream.timepoint.await %result_timepoint => %results : !stream.resource<external>{%c1024} loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  %3 = stream.tensor.export on(#hal.device.affinity<@__device_0>) %2 : tensor<16x16xf32> in !stream.resource<external>{%c1024} -> !hal.buffer_view loc(callsite("two.mlir":10:8 at "two.mlir":1:1))
  util.return %3 : !hal.buffer_view loc("two.mlir":1:1)
} loc("two.mlir":1:1)

// -----// IR Dump After ScheduleConcurrencyPass (iree-stream-schedule-concurrency) //----- //
util.func public @two(%arg0: !hal.buffer_view, %arg1: !hal.buffer_view) -> !hal.buffer_view attributes {iree.abi.stub, iree.reflection = {iree.abi.declaration = "sync func @two(%input0: !hal.buffer_view, %input1: !hal.buffer_view) -> (%output0: !hal.buffer_view)"}} {
  %c1024 = arith.constant 1024 : index loc(callsite("two.mlir":9:8 at "two.mlir":1:1))
  %c0 = arith.constant 0 : index loc(unknown)
  %c256 = arith.constant 256 : index loc(unknown)
  %c16 = arith.constant 16 : index loc(unknown)
  %c4 = arith.constant 4 : index loc(unknown)
  %element_type_f32 = hal.element_type<f32> : i32 loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  %dense_row_major = hal.encoding_type<dense_row_major> : i32 loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  hal.buffer_view.assert<%arg0 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  %0 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg0 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(callsite("two.mlir":2:8 at "two.mlir":1:1))
  hal.buffer_view.assert<%arg1 : !hal.buffer_view> message("tensor") shape([%c4, %c16]) type(%element_type_f32) encoding(%dense_row_major) loc(callsite("two.mlir":3:8 at "two.mlir":1:1))
  %1 = stream.tensor.import on(#hal.device.affinity<@__device_0>) %arg1 : !hal.buffer_view -> tensor<4x16xf32> in !stream.resource<external>{%c256} loc(callsite("two.mlir":3:8 at "two.mlir":1:1))
  %results, %result_timepoint = stream.async.execute on(#hal.device.affinity<@__device_0>) with(%0 as %arg2: !stream.resource<external>{%c256}, %1 as %arg3: !stream.resource<external>{%c256}) -> !stream.resource<external>{%c1024} {
    %4:2 = stream.async.concurrent with(%arg2 as %arg4: !stream.resource<external>{%c256}, %arg3 as %arg5: !stream.resource<external>{%c256}) -> (!stream.resource<transient>{%c256}, !stream.resource<transient>{%c256}) {
      %6 = stream.async.dispatch @two_dispatch_0::@two_dispatch_0_elementwise_64_f32(%arg4[%c0 to %c256 for %c256], %arg5[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}, !stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(callsite("two.mlir":4:8 at "two.mlir":1:1))
      %7 = stream.async.dispatch @two_dispatch_1::@two_dispatch_1_elementwise_64_f32(%arg4[%c0 to %c256 for %c256]) : (!stream.resource<external>{%c256}) -> !stream.resource<transient>{%c256} loc(callsite("two.mlir":5:8 at "two.mlir":1:1))
      stream.yield %6, %7 : !stream.resource<transient>{%c256}, !stream.resource<transient>{%c256} loc(fused[callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
    } loc(fused[callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
    %5 = stream.async.dispatch @two_dispatch_2::@two_dispatch_2_matmul_16x16x4_f32(%4#0[%c0 to %c256 for %c256], %4#1[%c0 to %c256 for %c256]) : (!stream.resource<transient>{%c256}, !stream.resource<transient>{%c256}) -> !stream.resource<external>{%c1024} loc(callsite("two.mlir":9:8 at "two.mlir":1:1))
    stream.yield %5 : !stream.resource<external>{%c1024} loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  } => !stream.timepoint loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  %2 = stream.timepoint.await %result_timepoint => %results : !stream.resource<external>{%c1024} loc(fused[callsite("two.mlir":9:8 at "two.mlir":1:1), callsite("two.mlir":5:8 at "two.mlir":1:1), callsite("two.mlir":4:8 at "two.mlir":1:1)])
  %3 = stream.tensor.export on(#hal.device.affinity<@__device_0>) %2 : tensor<16x16xf32> in !stream.resource<external>{%c1024} -> !hal.buffer_view loc(callsite("two.mlir":10:8 at "two.mlir":1:1))
  util.return %3 : !hal.buffer_view loc("two.mlir":1:1)
} loc("two.mlir":1:1)
