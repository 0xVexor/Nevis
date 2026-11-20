#!/usr/bin/env bash
# Builds nevis-core's WASM bindings (src-tauri/nevis-wasm) into wasm-out/{web,node}. Needs the wasm32 target
# (`rustup target add wasm32-unknown-unknown`) and a wasm-bindgen CLI of the same version as the crate
# (`cargo install wasm-bindgen-cli --version <the version pinned in nevis-wasm/Cargo.toml>`); set WASM_BINDGEN to its path if it is not on PATH.
# Usage: scripts/build-wasm.sh [web|node|all]   (default: all)
set -euo pipefail
cd "$(dirname "$0")/.."
target="${1:-all}"
bindgen="${WASM_BINDGEN:-wasm-bindgen}"
want=$(sed -n 's/^wasm-bindgen = "=\(.*\)"/\1/p' src-tauri/nevis-wasm/Cargo.toml)
have=$("$bindgen" --version | awk '{print $2}')
[ "$want" = "$have" ] || { echo "wasm-bindgen CLI is $have but nevis-wasm pins $want" >&2; exit 1; }
(cd src-tauri && cargo build -p nevis-wasm --target wasm32-unknown-unknown --release)
wasm="$(cd src-tauri && cargo metadata --format-version 1 --no-deps | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')/wasm32-unknown-unknown/release/nevis_wasm.wasm"
for t in web node; do
  [ "$target" = all ] || [ "$target" = "$t" ] || continue
  flag=$([ "$t" = node ] && echo nodejs || echo web)
  "$bindgen" --target "$flag" --out-dir "wasm-out/$t" --out-name nevis_wasm "$wasm"
  # the nodejs glue is CommonJS; this package is "type": "module"
  [ "$t" = node ] && echo '{"type":"commonjs"}' > wasm-out/node/package.json
done
