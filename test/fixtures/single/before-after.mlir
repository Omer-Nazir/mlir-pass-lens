func.func @main() {
  return
}
// -----// IR Dump Before Canonicalizer (canonicalize) ('func.func' operation: @main) //----- //
func.func @main() {
  return
}
// -----// IR Dump After Canonicalizer (canonicalize) ('func.func' operation: @main) //----- //
func.func @main() {
  return
}
// -----// IR Dump Before CSE (cse) ('func.func' operation: @main) //----- //
func.func @main() {
  return
}
// -----// IR Dump Before Canonicalizer (canonicalize) ('func.func' operation: @main) //----- //
func.func @main() {
  return
}
// -----// IR Dump After Canonicalizer (canonicalize) ('func.func' operation: @main) //----- //
func.func @main() {
  %c0 = arith.constant 0 : index
  return
}
