#!/usr/bin/env python3
"""Write a deep MLP (matmul + bias + relu per layer) to stdout.

Each layer becomes its own dispatch, so the after-all dump grows roughly
linearly with the layer count. Usage: gen-large-mlp.py <layers>
"""
import sys

layers = int(sys.argv[1]) if len(sys.argv) > 1 else 64
n = 64
print("#map_bias = affine_map<(d0, d1) -> (d1)>")
print("#map_id = affine_map<(d0, d1) -> (d0, d1)>")
args = ["%x: tensor<8x64xf32>"]
for i in range(layers):
    args.append(f"%w{i}: tensor<{n}x{n}xf32>")
    args.append(f"%b{i}: tensor<{n}xf32>")
print(f"func.func @deep_mlp({', '.join(args)}) -> tensor<8x{n}xf32> {{")
print("  %zero = arith.constant 0.0 : f32")
prev = "%x"
for i in range(layers):
    print(f"  %e{i} = tensor.empty() : tensor<8x{n}xf32>")
    print(f"  %f{i} = linalg.fill ins(%zero : f32) outs(%e{i} : tensor<8x{n}xf32>) -> tensor<8x{n}xf32>")
    print(f"  %m{i} = linalg.matmul ins({prev}, %w{i} : tensor<8x{n}xf32>, tensor<{n}x{n}xf32>) outs(%f{i} : tensor<8x{n}xf32>) -> tensor<8x{n}xf32>")
    print(f"  %h{i} = linalg.generic {{indexing_maps = [#map_id, #map_bias, #map_id], iterator_types = [\"parallel\", \"parallel\"]}}")
    print(f"      ins(%m{i}, %b{i} : tensor<8x{n}xf32>, tensor<{n}xf32>) outs(%e{i} : tensor<8x{n}xf32>) {{")
    print("  ^bb0(%in: f32, %bias: f32, %out: f32):")
    print("    %s = arith.addf %in, %bias : f32")
    print("    %r = arith.maximumf %s, %zero : f32")
    print("    linalg.yield %r : f32")
    print(f"  }} -> tensor<8x{n}xf32>")
    prev = f"%h{i}"
print(f"  return {prev} : tensor<8x{n}xf32>")
print("}")
