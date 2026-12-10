// -----// IR Dump After CSE (cse) ('func.func' operation: @a) //----- //
func.func @a() {
  return
}
// -----// IR Dump After CSE (cse) ('func.func' operation: @b) //----- //
func.func @b() {
  return
}
// -----// IR Dump After Canonicalizer (canonicalize) ('func.func' operation: @a) //----- //
func.func @a() {
  return
}
