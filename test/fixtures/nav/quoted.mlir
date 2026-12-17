func.func @q(%x: !torch.vtensor<[4],si8>, %s: !torch.float, %z: !torch.int) -> !torch.vtensor<[4],si8> {
  %0 = torch.operator "onnx.DequantizeLinear"(%x, %s, %z) : (!torch.vtensor<[4],si8>, !torch.float, !torch.int) -> !torch.vtensor<[4],f32>
  %1 = torch.operator "onnx.Relu"(%0) : (!torch.vtensor<[4],f32>) -> !torch.vtensor<[4],f32>
  %2 = "torch.operator"(%1) <{name = "onnx.Relu"}> : (!torch.vtensor<[4],f32>) -> !torch.vtensor<[4],f32>
  %3 = torch.operator "onnx.DynamicQuantizeLinear"(%2) : (!torch.vtensor<[4],f32>) -> !torch.vtensor<[4],si8>
  %4 = torch.constant.str "none"
  %5 = torch.operator "onnx.QuantizeLinear"(%3, %s, %z) : (!torch.vtensor<[4],si8>, !torch.float, !torch.int) -> !torch.vtensor<[4],si8>
  return %5 : !torch.vtensor<[4],si8>
}
